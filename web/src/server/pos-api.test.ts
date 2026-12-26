import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  API_RATE_LIMIT_PER_MINUTE,
  MAX_ACTIVE_API_KEYS,
  authenticateApiKey,
  createApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiPrincipal,
} from "./api-keys";
import { withDbContext, withTenant } from "./db/tenant";
import {
  createTicketForKey,
  getTicketForKey,
  listBranchesForKey,
  readyByNumberForKey,
  transitionTicketForKey,
  type ApiTicket,
} from "./pos-api";
import { createScreen, getScreenView } from "./tickets";
import { clearExpiredApiRecords } from "./worker";

const BASE = "https://nidaa.test";

let app: Pool;
let worker: Pool;
let owner: Client;

type Shop = { establishmentId: string; branchId: string; otherBranchId: string };

async function newShop(): Promise<Shop> {
  const establishmentId = randomUUID();
  return withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مقهى', $2)", [
      establishmentId,
      `api-${establishmentId.slice(0, 8)}`,
    ]);
    const b1 = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'الأول') returning id", [
      establishmentId,
    ]);
    const b2 = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'الثاني') returning id", [
      establishmentId,
    ]);
    return { establishmentId, branchId: b1.rows[0].id, otherBranchId: b2.rows[0].id };
  });
}

async function newKey(shop: Shop, opts: { branchId?: string | null; isTest?: boolean } = {}) {
  const r = await createApiKey(app, shop.establishmentId, {
    name: "كاشير",
    branchId: opts.branchId === undefined ? shop.branchId : opts.branchId,
    isTest: opts.isTest ?? false,
  });
  if (!r.ok) throw new Error(r.reason);
  const auth = await authenticateApiKey(app, `Bearer ${r.key}`);
  if (!auth.ok) throw new Error(auth.reason);
  return { key: r.key, principal: auth.principal, apiKey: r.apiKey };
}

async function create(principal: ApiPrincipal, body: unknown, idempotencyKey: string | null = null) {
  return createTicketForKey(app, principal, body, idempotencyKey, BASE);
}

async function countTickets(shop: Shop, number: string) {
  const { rows } = await withTenant(app, shop.establishmentId, (c) =>
    c.query<{ n: number }>("select count(*)::int as n from tickets where number = $1", [number]),
  );
  return rows[0].n;
}

async function jobCount(shop: Shop, ticketId: string) {
  const { rows } = await withTenant(app, shop.establishmentId, (c) =>
    c.query<{ n: number }>("select count(*)::int as n from jobs where ticket_id = $1", [ticketId]),
  );
  return rows[0].n;
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 8 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 2 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});

afterAll(async () => {
  await Promise.all([app.end(), worker.end(), owner.end()]);
});

describe("API keys", () => {
  it("returns the key once and stores only its hash", async () => {
    const shop = await newShop();
    const { key, apiKey } = await newKey(shop);
    expect(key).toMatch(/^nd_live_[A-Za-z0-9]{6}_[A-Za-z0-9_-]{43}$/);
    expect(key.startsWith(apiKey.prefix + "_")).toBe(true);
    const listed = await listApiKeys(app, shop.establishmentId);
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(key);
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ row: string }>("select row_to_json(k)::text as row from api_keys k"),
    );
    // Everything after the prefix is the secret. It may itself contain "_", so it is not found by splitting.
    const secret = key.slice(apiKey.prefix.length + 1);
    expect(secret).toHaveLength(43);
    expect(rows[0].row).not.toContain(secret);
  });

  it("gives the same answer for missing, malformed, unknown and revoked keys", async () => {
    const shop = await newShop();
    const { key, apiKey } = await newKey(shop);
    const unknown = key.slice(0, -4) + (key.endsWith("AAAA") ? "BBBB" : "AAAA");
    await revokeApiKey(app, shop.establishmentId, apiKey.id);
    const results = await Promise.all(
      [null, "", "Bearer", "Basic abc", `Bearer ${key} extra`, "Bearer nd_live_x", `Bearer ${unknown}`, `Bearer ${key}`].map(
        (header) => authenticateApiKey(app, header),
      ),
    );
    for (const r of results) expect(r).toEqual({ ok: false, reason: "unauthorized" });
  });

  it("refuses a branch of another establishment and caps active keys", async () => {
    const a = await newShop();
    const b = await newShop();
    expect(await createApiKey(app, a.establishmentId, { name: "x", branchId: b.branchId, isTest: false })).toEqual({
      ok: false,
      reason: "branch_not_found",
    });
    const shop = await newShop();
    const all = await Promise.all(
      Array.from({ length: MAX_ACTIVE_API_KEYS + 3 }, () =>
        createApiKey(app, shop.establishmentId, { name: "k", branchId: null, isTest: false }),
      ),
    );
    expect(all.filter((r) => r.ok)).toHaveLength(MAX_ACTIVE_API_KEYS);
    expect(all.filter((r) => !r.ok && r.reason === "too_many_keys")).toHaveLength(3);
  });

  it("limits requests per key per minute and says when to retry", async () => {
    const shop = await newShop();
    const { key, principal } = await newKey(shop);
    // Fill the current window instead of sending 120 requests; retry once if the minute rolls over.
    for (let attempt = 0; attempt < 2; attempt++) {
      await withTenant(app, shop.establishmentId, (c) =>
        c.query(
          `insert into api_rate (establishment_id, api_key_id, window_start, requests)
           values ($1, $2, date_trunc('minute', now()), $3)
           on conflict (api_key_id, window_start) do update set requests = excluded.requests`,
          [shop.establishmentId, principal.keyId, API_RATE_LIMIT_PER_MINUTE],
        ),
      );
      const r = await authenticateApiKey(app, `Bearer ${key}`);
      if (r.ok) continue;
      expect(r.reason).toBe("rate_limited");
      if (r.reason === "rate_limited") {
        expect(r.retryAfterSeconds).toBeGreaterThanOrEqual(1);
        expect(r.retryAfterSeconds).toBeLessThanOrEqual(60);
      }
      return;
    }
    throw new Error("rate limit never triggered");
  });
});

describe("POS API", () => {
  it("creates a ticket for the key's branch", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    const r = await create(principal, { number: " 15 ", customer_name: "نورة", external_ref: "POS-1" });
    expect(r.status).toBe(201);
    const t = r.body as ApiTicket;
    expect(t).toMatchObject({ branch_id: shop.branchId, number: "15", status: "waiting", customer_name: "نورة", test: false });
    expect(t.customer_url).toMatch(/^https:\/\/nidaa\.test\/t\/[A-Za-z0-9_-]{22}$/);
    expect(await getTicketForKey(app, principal, t.id, BASE)).toMatchObject({ status: 200, body: { id: t.id } });
  });

  it("validates input with field names and never accepts unknown fields", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    const missing = await create(principal, { customer_name: "x" });
    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toContain('"field":"number"');
    const extra = await create(principal, { number: "1", status: "ready" });
    expect(extra.status).toBe(400);
    expect(JSON.stringify(extra.body)).toContain('"field":"status"');
    for (const body of [null, "15", [], { number: "has space" }, { number: "1", note: "x".repeat(201) }]) {
      expect((await create(principal, body)).status).toBe(400);
    }
  });

  it("keeps a branch key to its branch and asks establishment keys which branch", async () => {
    const shop = await newShop();
    const branchKey = await newKey(shop);
    expect((await create(branchKey.principal, { number: "1", branch_id: shop.otherBranchId })).status).toBe(403);
    const wide = await newKey(shop, { branchId: null });
    const noBranch = await create(wide.principal, { number: "2" });
    expect(noBranch.status).toBe(400);
    expect(JSON.stringify(noBranch.body)).toContain("branch_id");
    expect((await create(wide.principal, { number: "2", branch_id: shop.otherBranchId })).status).toBe(201);
    const branches = await listBranchesForKey(app, branchKey.principal);
    expect(branches.body).toEqual({ data: [{ id: shop.branchId, name: "الأول" }] });
  });

  it("never reaches another establishment's tickets or branches", async () => {
    const a = await newShop();
    const b = await newShop();
    const keyA = await newKey(a, { branchId: null });
    const keyB = await newKey(b);
    const tb = (await create(keyB.principal, { number: "9" })).body as ApiTicket;
    expect((await getTicketForKey(app, keyA.principal, tb.id, BASE)).status).toBe(404);
    expect((await transitionTicketForKey(app, keyA.principal, tb.id, "ready", BASE)).status).toBe(404);
    expect((await create(keyA.principal, { number: "9", branch_id: b.branchId })).status).toBe(400);
    expect((await getTicketForKey(app, keyA.principal, "not-a-uuid", BASE)).status).toBe(404);
  });

  it("rejects a duplicate number with 409", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    expect((await create(principal, { number: "33" })).status).toBe(201);
    const dup = await create(principal, { number: "33" });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ error: { code: "number_taken" } });
  });

  it("replays the first response for a repeated Idempotency-Key, even when sent concurrently", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    const results = await Promise.all(Array.from({ length: 5 }, () => create(principal, { number: "50" }, "order-50")));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => (r.body as ApiTicket).id)).size).toBe(1);
    expect(results.filter((r) => r.replayed)).toHaveLength(4);
    expect(await countTickets(shop, "50")).toBe(1);

    const reused = await create(principal, { number: "51" }, "order-50");
    expect(reused.status).toBe(422);
    expect(await countTickets(shop, "51")).toBe(0);
    // A different key with the same Idempotency-Key is a separate request.
    const other = await newKey(shop);
    expect((await createTicketForKey(app, other.principal, { number: "52" }, "order-50", BASE)).status).toBe(201);
  });

  it("moves a ticket through its states and rings only once", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    const t = (await create(principal, { number: "70" })).body as ApiTicket;
    expect((await transitionTicketForKey(app, principal, t.id, "ready", BASE)).body).toMatchObject({ status: "ready", changed: true });
    expect((await transitionTicketForKey(app, principal, t.id, "ready", BASE)).body).toMatchObject({ changed: false });
    expect(await jobCount(shop, t.id)).toBe(4);
    expect((await transitionTicketForKey(app, principal, t.id, "handed_over", BASE)).body).toMatchObject({
      status: "handed_over",
    });
    expect((await transitionTicketForKey(app, principal, t.id, "cancel", BASE)).status).toBe(409);
  });

  it("marks today's ticket ready by its order number", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    const first = (await create(principal, { number: "A-7" })).body as ApiTicket;
    await transitionTicketForKey(app, principal, first.id, "cancel", BASE);
    const second = (await create(principal, { number: "A-7" })).body as ApiTicket;
    const r = await readyByNumberForKey(app, principal, { number: "A-7" }, BASE);
    expect(r.body).toMatchObject({ id: second.id, status: "ready", changed: true });
    expect((await readyByNumberForKey(app, principal, { number: "404" }, BASE)).status).toBe(404);
    expect((await readyByNumberForKey(app, principal, { number: "" }, BASE)).status).toBe(400);
  });

  it("keeps test keys away from real tickets, phones and screens", async () => {
    const shop = await newShop();
    const live = await newKey(shop);
    const test = await newKey(shop, { isTest: true });
    const real = (await create(live.principal, { number: "42" })).body as ApiTicket;
    // Separate number spaces: testing with 42 does not block the real 42.
    const fake = await create(test.principal, { number: "42" });
    expect(fake.status).toBe(201);
    const fakeTicket = fake.body as ApiTicket;
    expect(fakeTicket.test).toBe(true);

    expect((await getTicketForKey(app, test.principal, real.id, BASE)).status).toBe(404);
    expect((await transitionTicketForKey(app, test.principal, real.id, "ready", BASE)).status).toBe(404);
    expect((await getTicketForKey(app, live.principal, fakeTicket.id, BASE)).status).toBe(404);

    expect((await transitionTicketForKey(app, test.principal, fakeTicket.id, "ready", BASE)).body).toMatchObject({
      status: "ready",
    });
    expect(await jobCount(shop, fakeTicket.id)).toBe(0);
    expect((await readyByNumberForKey(app, test.principal, { number: "42" }, BASE)).body).toMatchObject({
      id: fakeTicket.id,
      changed: false,
    });

    const screen = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "kitchen", name: "مطبخ" });
    if (!screen.ok) throw new Error(screen.reason);
    const view = await getScreenView(app, screen.token);
    expect(view?.tickets.map((t) => t.id)).toEqual([real.id]);
  });
});

describe("API tables", () => {
  it("are isolated per establishment by row level security", async () => {
    const a = await newShop();
    const b = await newShop();
    const keyB = await newKey(b);
    await create(keyB.principal, { number: "1" }, "idem-b");
    const seenFromA = await withTenant(app, a.establishmentId, async (c) => {
      const idem = await c.query<{ n: number }>("select count(*)::int as n from api_idempotency");
      const rate = await c.query<{ n: number }>("select count(*)::int as n from api_rate");
      return [idem.rows[0].n, rate.rows[0].n];
    });
    expect(seenFromA).toEqual([0, 0]);
    const seenWithoutTenant = await withDbContext(app, {}, async (c) => {
      const idem = await c.query<{ n: number }>("select count(*)::int as n from api_idempotency");
      return idem.rows[0].n;
    });
    expect(seenWithoutTenant).toBe(0);
    await expect(
      withTenant(app, a.establishmentId, (c) =>
        c.query(
          `insert into api_rate (establishment_id, api_key_id, window_start, requests) values ($1, $2, now(), 1)`,
          [b.establishmentId, keyB.principal.keyId],
        ),
      ),
    ).rejects.toThrow();
  });

  it("lets the worker clear expired idempotency records and old rate windows", async () => {
    const shop = await newShop();
    const { principal } = await newKey(shop);
    await create(principal, { number: "80" }, "old-request");
    await withTenant(app, shop.establishmentId, async (c) => {
      await c.query("update api_idempotency set created_at = now() - interval '25 hours' where api_key_id = $1", [principal.keyId]);
      await c.query("update api_rate set window_start = now() - interval '2 hours' where api_key_id = $1", [principal.keyId]);
    });
    expect(await clearExpiredApiRecords(worker)).toBeGreaterThanOrEqual(2);
    const left = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ n: number }>("select count(*)::int as n from api_idempotency where api_key_id = $1", [principal.keyId]),
    );
    expect(left.rows[0].n).toBe(0);
    // The expired Idempotency-Key can be used again for a new request.
    expect((await create(principal, { number: "81" }, "old-request")).status).toBe(201);
  });
});
