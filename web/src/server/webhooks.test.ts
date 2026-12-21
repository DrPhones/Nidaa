import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import { cancelTicket, createTicket, markHandedOver, markReady, markSeenByCustomer, ticketInputSchema } from "./tickets";
import { guardedLookup, HttpsWebhookSender } from "./webhook-sender";
import {
  checkWebhookUrl,
  createWebhookEndpoint,
  disableWebhookEndpoint,
  isBlockedAddress,
  listWebhookEndpoints,
  MAX_WEBHOOK_ENDPOINTS,
  signWebhook,
  verifyWebhookSignature,
  webhookSecret,
} from "./webhooks";
import {
  clearOldWebhookDeliveries,
  deliverDueWebhooks,
  WEBHOOK_MAX_ATTEMPTS,
  type WebhookSender,
} from "./worker";

const KEY = Buffer.from("test-webhook-server-key-0123456789abcdef");

let app: Pool;
let worker: Pool;

type Shop = { establishmentId: string; branchId: string };

async function newShop(): Promise<Shop> {
  const establishmentId = randomUUID();
  return withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مطعم', $2)", [
      establishmentId,
      `wh-${establishmentId.slice(0, 8)}`,
    ]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'فرع') returning id", [
      establishmentId,
    ]);
    return { establishmentId, branchId: b.rows[0].id };
  });
}

async function endpoint(shop: Shop, url = "https://pos.example.com/hook", isTest = false) {
  const r = await createWebhookEndpoint(app, shop.establishmentId, { url, isTest }, KEY);
  if (!r.ok) throw new Error(r.reason);
  return r;
}

async function ticket(shop: Shop, number: string, isTest = false) {
  if (isTest) {
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ id: string; public_token: string }>(
        `insert into tickets (establishment_id, branch_id, business_date, number, public_token, created_via, is_test)
         values ($1, $2, current_date, $3, $4, 'api', true) returning id, public_token`,
        [shop.establishmentId, shop.branchId, number, randomUUID().replace(/-/g, "").slice(0, 22)],
      ),
    );
    return { id: rows[0].id, publicToken: rows[0].public_token };
  }
  const r = await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: shop.branchId, number }), "api");
  if (!r.ok) throw new Error(r.reason);
  return r.ticket;
}

async function deliveries(shop: Shop) {
  const { rows } = await withTenant(app, shop.establishmentId, (c) =>
    c.query<{
      endpoint_id: string;
      event_type: string;
      attempts: number;
      delivered: boolean;
      failed: boolean;
      last_status: number | null;
      last_error: string | null;
      wait: number;
      payload: { ticket: Record<string, unknown> };
    }>(
      `select endpoint_id, event_type, attempts, delivered_at is not null as delivered, failed_at is not null as failed,
              last_status, last_error, round(extract(epoch from next_attempt_at - now()))::int as wait, payload
       from webhook_deliveries order by created_at, event_type`,
    ),
  );
  return rows;
}

const makeAllDue = () => worker.query("update webhook_deliveries set next_attempt_at = now() where delivered_at is null");

class FakeSender implements WebhookSender {
  calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  constructor(private readonly answer: () => number | Error = () => 200) {}
  async post(url: string, body: string, headers: Record<string, string>) {
    await new Promise((r) => setTimeout(r, 5));
    this.calls.push({ url, body, headers });
    const a = this.answer();
    if (a instanceof Error) throw a;
    return { status: a };
  }
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 4 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 4 });
});

afterAll(async () => {
  await Promise.all([app.end(), worker.end()]);
});

describe("webhook signatures", () => {
  const secret = webhookSecret(KEY, randomUUID(), 1);
  const body = '{"id":"1","type":"ticket.ready"}';
  const now = 1_800_000_000;

  it("derives a distinct secret per endpoint and version", () => {
    const id = randomUUID();
    expect(webhookSecret(KEY, id, 1)).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(webhookSecret(KEY, id, 1)).toBe(webhookSecret(KEY, id, 1));
    expect(webhookSecret(KEY, id, 2)).not.toBe(webhookSecret(KEY, id, 1));
    expect(webhookSecret(KEY, randomUUID(), 1)).not.toBe(webhookSecret(KEY, id, 1));
  });

  it("verifies only the exact body, secret and a fresh timestamp", () => {
    const header = signWebhook(secret, now, body);
    expect(verifyWebhookSignature(secret, header, body, now + 10)).toBe(true);
    expect(verifyWebhookSignature(secret, header, body + " ", now)).toBe(false);
    expect(verifyWebhookSignature(webhookSecret(KEY, randomUUID(), 1), header, body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, header, body, now + 301)).toBe(false);
    expect(verifyWebhookSignature(secret, null, body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, "t=abc,v1=00", body, now)).toBe(false);
    expect(verifyWebhookSignature(secret, `t=${now},v1=${"0".repeat(64)},${header.split(",")[1]}`, body, now)).toBe(true);
  });
});

describe("webhook destinations", () => {
  it("blocks local, private, metadata and reserved addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "64:ff9b::a00:1",
      "not-an-ip",
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it("accepts only public https URLs on the default port", () => {
    for (const url of [
      "http://pos.example.com/hook",
      "https://localhost/hook",
      "https://localhost./hook",
      "https://127.0.0.1/hook",
      "https://[::1]/hook",
      "https://169.254.169.254/latest",
      "https://user:pw@pos.example.com/",
      "https://pos.example.com:8443/hook",
      "https://intranet/hook",
      "https://db.internal/hook",
      "not a url",
    ]) {
      expect(checkWebhookUrl(url).ok, url).toBe(false);
    }
    expect(checkWebhookUrl("https://pos.example.com/hook?shop=1").ok).toBe(true);
    expect(checkWebhookUrl("https://8.8.8.8/hook").ok).toBe(true);
  });

  it("refuses a host name that resolves to a private address when connecting", async () => {
    for (const all of [true, false]) {
      const error = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
        guardedLookup("localhost", { all } as never, (err) => resolve(err)),
      );
      expect(error?.code, `all=${all}`).toBe("EADDRBLOCKED");
    }
    await expect(new HttpsWebhookSender().post("https://127.0.0.1/hook", "{}", {})).rejects.toThrow(/refused/);
  });
});

describe("webhook endpoints and events", () => {
  it("shows the secret once and caps active endpoints", async () => {
    const shop = await newShop();
    const first = await endpoint(shop);
    expect(first.secret).toBe(webhookSecret(KEY, first.endpoint.id, 1));
    const listed = await listWebhookEndpoints(app, shop.establishmentId);
    expect(JSON.stringify(listed)).not.toContain(first.secret);
    expect(await createWebhookEndpoint(app, shop.establishmentId, { url: "http://x.example.com", isTest: false }, KEY)).toMatchObject({
      ok: false,
      reason: "invalid_url",
    });
    const more = await Promise.all(
      Array.from({ length: MAX_WEBHOOK_ENDPOINTS + 1 }, (_, i) =>
        createWebhookEndpoint(app, shop.establishmentId, { url: `https://h${i}.example.com/`, isTest: false }, KEY),
      ),
    );
    expect(more.filter((r) => r.ok)).toHaveLength(MAX_WEBHOOK_ENDPOINTS - 1);
  });

  it("queues one event per change for live endpoints, nothing for no-op changes", async () => {
    const shop = await newShop();
    const live = await endpoint(shop);
    const off = await endpoint(shop, "https://old.example.com/hook");
    await disableWebhookEndpoint(app, shop.establishmentId, off.endpoint.id);
    await endpoint(shop, "https://sandbox.example.com/hook", true);
    const other = await newShop();
    await endpoint(other, "https://other.example.com/hook");

    const t = await ticket(shop, "10");
    await markReady(app, shop.establishmentId, t.id);
    await markReady(app, shop.establishmentId, t.id);
    await markSeenByCustomer(app, t.publicToken);
    await markSeenByCustomer(app, t.publicToken);
    await markHandedOver(app, shop.establishmentId, t.id);
    const c = await ticket(shop, "11");
    await cancelTicket(app, shop.establishmentId, c.id);

    const rows = await deliveries(shop);
    expect(rows.map((r) => r.event_type).sort()).toEqual(
      ["ticket.cancelled", "ticket.handed_over", "ticket.ready", "ticket.seen"].sort(),
    );
    expect(new Set(rows.map((r) => r.endpoint_id))).toEqual(new Set([live.endpoint.id]));
    const ready = rows.find((r) => r.event_type === "ticket.ready");
    expect(ready?.payload.ticket).toMatchObject({ id: t.id, number: "10", status: "ready", test: false });
    expect(ready?.payload.ticket).not.toHaveProperty("customer_name");
    expect(await deliveries(other)).toHaveLength(0);
  });

  it("an order handed over straight from waiting sends only ticket.handed_over", async () => {
    const shop = await newShop();
    await endpoint(shop);
    const t = await ticket(shop, "12");
    await markHandedOver(app, shop.establishmentId, t.id);
    const rows = await deliveries(shop);
    expect(rows.map((r) => r.event_type)).toEqual(["ticket.handed_over"]);
    expect(rows[0].payload.ticket).toMatchObject({ id: t.id, status: "handed_over", ready_at: null });
  });

  it("sends test tickets' events to test endpoints only", async () => {
    const shop = await newShop();
    await endpoint(shop);
    const sandbox = await endpoint(shop, "https://sandbox.example.com/hook", true);
    const t = await ticket(shop, "T1", true);
    await markReady(app, shop.establishmentId, t.id);
    const rows = await deliveries(shop);
    expect(rows).toHaveLength(1);
    expect(rows[0].endpoint_id).toBe(sandbox.endpoint.id);
    expect(rows[0].payload.ticket).toMatchObject({ test: true });
  });

  it("isolates endpoints and deliveries per establishment", async () => {
    const a = await newShop();
    const b = await newShop();
    await endpoint(b);
    await markReady(app, b.establishmentId, (await ticket(b, "1")).id);
    const seen = await withTenant(app, a.establishmentId, async (c) => [
      (await c.query<{ n: number }>("select count(*)::int as n from webhook_endpoints")).rows[0].n,
      (await c.query<{ n: number }>("select count(*)::int as n from webhook_deliveries")).rows[0].n,
    ]);
    expect(seen).toEqual([0, 0]);
  });
});

describe("webhook delivery", () => {
  // Deliveries are claimed across establishments; each test drains what it created.
  async function drain(sender: WebhookSender) {
    let total = 0;
    for (;;) {
      const n = await deliverDueWebhooks(worker, sender, KEY, 50, () => 1_800_000_000);
      total += n;
      if (n === 0) return total;
    }
  }

  it("signs each delivery so the receiver can verify it", async () => {
    await drain(new FakeSender());
    const shop = await newShop();
    const ep = await endpoint(shop, "https://receiver.example.com/nidaa");
    const t = await ticket(shop, "20");
    await markReady(app, shop.establishmentId, t.id);
    const sender = new FakeSender();
    await drain(sender);
    const call = sender.calls.find((c) => c.url === "https://receiver.example.com/nidaa");
    expect(call).toBeDefined();
    const body = JSON.parse(call!.body);
    expect(body).toMatchObject({ type: "ticket.ready", data: { ticket: { id: t.id, status: "ready" } } });
    expect(call!.headers["Nidaa-Event-Id"]).toBe(body.id);
    expect(verifyWebhookSignature(ep.secret, call!.headers["Nidaa-Signature"], call!.body, 1_800_000_000)).toBe(true);
    expect((await deliveries(shop))[0]).toMatchObject({ delivered: true, attempts: 1, last_status: 200 });
    // Delivered rows are not sent again.
    const again = new FakeSender();
    await drain(again);
    expect(again.calls.filter((c) => c.url === call!.url)).toHaveLength(0);
  });

  it("retries failures with backoff, then gives up", async () => {
    await drain(new FakeSender());
    const shop = await newShop();
    await endpoint(shop, "https://flaky.example.com/hook");
    await markReady(app, shop.establishmentId, (await ticket(shop, "30")).id);
    await drain(new FakeSender(() => 503));
    let [row] = await deliveries(shop);
    expect(row).toMatchObject({ delivered: false, failed: false, attempts: 1, last_status: 503, last_error: "HTTP 503" });
    expect(row.wait).toBeGreaterThanOrEqual(25);
    expect(row.wait).toBeLessThanOrEqual(31);
    for (let i = 1; i < WEBHOOK_MAX_ATTEMPTS; i++) {
      await makeAllDue();
      await drain(new FakeSender(() => new Error("connect ECONNREFUSED")));
    }
    [row] = await deliveries(shop);
    expect(row).toMatchObject({ failed: true, attempts: WEBHOOK_MAX_ATTEMPTS, last_error: "connect ECONNREFUSED" });
  });

  it("never sends one delivery twice when two workers run at once", async () => {
    await drain(new FakeSender());
    const shop = await newShop();
    await endpoint(shop, "https://busy.example.com/hook");
    for (let i = 0; i < 6; i++) await markReady(app, shop.establishmentId, (await ticket(shop, `C${i}`)).id);
    const sender = new FakeSender();
    await Promise.all([drain(sender), drain(sender)]);
    const ids = sender.calls.filter((c) => c.url === "https://busy.example.com/hook").map((c) => c.headers["Nidaa-Event-Id"]);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
  });

  it("does not send to a disabled endpoint and clears old settled rows", async () => {
    await drain(new FakeSender());
    const shop = await newShop();
    const ep = await endpoint(shop, "https://gone.example.com/hook");
    await markReady(app, shop.establishmentId, (await ticket(shop, "40")).id);
    await disableWebhookEndpoint(app, shop.establishmentId, ep.endpoint.id);
    const sender = new FakeSender();
    await drain(sender);
    expect(sender.calls.filter((c) => c.url === "https://gone.example.com/hook")).toHaveLength(0);
    expect((await deliveries(shop))[0]).toMatchObject({ failed: true, last_error: "endpoint disabled" });
    await worker.query("update webhook_deliveries set created_at = now() - interval '31 days' where endpoint_id = $1", [
      ep.endpoint.id,
    ]);
    expect(await clearOldWebhookDeliveries(worker)).toBeGreaterThanOrEqual(1);
    expect(await deliveries(shop)).toHaveLength(0);
  });
});
