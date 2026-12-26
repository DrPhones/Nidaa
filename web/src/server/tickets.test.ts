import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import {
  RING_SCHEDULE_MINUTES,
  addPushSubscription,
  cancelTicket,
  createScreen,
  createTicket,
  getCustomerTicket,
  getScreenView,
  listTodayTickets,
  markComing,
  markHandedOver,
  markReady,
  markReadyFromScreen,
  markSeenByCustomer,
  revokeScreen,
  ticketInputSchema,
} from "./tickets";
import {
  clearOldAuthRecords,
  clearOldTicketPii,
  nextDueAt,
  processDueJobs,
  runDueWork,
  type PushMessage,
  type PushTarget,
  type Pusher,
} from "./worker";

let app: Pool;
let worker: Pool;
let owner: Client;

type Shop = { establishmentId: string; branchId: string; otherBranchId: string };

async function newShop(): Promise<Shop> {
  const establishmentId = randomUUID();
  return withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مطعم', $2)", [
      establishmentId,
      `t-${establishmentId.slice(0, 8)}`,
    ]);
    const b1 = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'النهضة') returning id", [
      establishmentId,
    ]);
    const b2 = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'العليا') returning id", [
      establishmentId,
    ]);
    return { establishmentId, branchId: b1.rows[0].id, otherBranchId: b2.rows[0].id };
  });
}

const input = (branchId: string, number: string, extra: Record<string, unknown> = {}) =>
  ticketInputSchema.parse({ branchId, number, ...extra });

async function ticket(shop: Shop, number: string) {
  const r = await createTicket(app, shop.establishmentId, input(shop.branchId, number, { customerName: "محمد" }), "dashboard");
  if (!r.ok) throw new Error(r.reason);
  return r.ticket;
}

async function jobsFor(establishmentId: string, ticketId: string) {
  const { rows } = await withTenant(app, establishmentId, (c) =>
    c.query<{ minutes: number; done: boolean }>(
      `select round(extract(epoch from run_at - created_at) / 60)::int as minutes, done_at is not null as done
       from jobs where ticket_id = $1 order by run_at`,
      [ticketId],
    ),
  );
  return rows;
}

class RecordingPusher implements Pusher {
  sent: { target: PushTarget; message: PushMessage; topic: string }[] = [];
  constructor(private readonly outcome: (t: PushTarget) => "sent" | "gone" | "fail" = () => "sent") {}
  async send(target: PushTarget, message: PushMessage, topic: string) {
    const o = this.outcome(target);
    if (o === "fail") throw new Error("push service down");
    this.sent.push({ target, message, topic });
    return o;
  }
}

const sub = (n: number) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${n}-${randomUUID()}`,
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" },
});

/** Makes all of a ticket's queued rings due now (instead of waiting minutes). */
async function makeJobsDue(establishmentId: string, ticketId: string) {
  await withTenant(app, establishmentId, (c) => c.query("update jobs set run_at = now() where ticket_id = $1", [ticketId]));
}

/**
 * The worker claims due jobs of every establishment. Other tests (and other
 * test files) leave due rings behind; drain them first so a test only sees its own.
 */
async function drainDueJobs() {
  while ((await processDueJobs(worker, new RecordingPusher(), 100)) > 0) {
    // keep draining
  }
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 4 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 4 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});

afterAll(async () => {
  await Promise.all([app.end(), worker.end(), owner.end()]);
});

describe("tickets", () => {
  it("allows one live ticket per number per branch per day", async () => {
    const shop = await newShop();
    await ticket(shop, "101");
    expect(await createTicket(app, shop.establishmentId, input(shop.branchId, "101"), "dashboard")).toEqual({
      ok: false,
      reason: "number_taken",
    });
    // Another branch may use the same number.
    expect((await createTicket(app, shop.establishmentId, input(shop.otherBranchId, "101"), "dashboard")).ok).toBe(true);
  });

  it("frees the number when the ticket is cancelled", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "7");
    await cancelTicket(app, shop.establishmentId, t.id);
    expect((await createTicket(app, shop.establishmentId, input(shop.branchId, "7"), "dashboard")).ok).toBe(true);
  });

  it("refuses another establishment's branch", async () => {
    const a = await newShop();
    const b = await newShop();
    expect(await createTicket(app, a.establishmentId, input(b.branchId, "1"), "dashboard")).toEqual({
      ok: false,
      reason: "branch_not_found",
    });
  });

  it("queues one ring and the re-rings when ready, and nothing more on a second ready", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "5");
    expect(await markReady(app, shop.establishmentId, t.id)).toMatchObject({ ok: true, changed: true });
    expect(await markReady(app, shop.establishmentId, t.id)).toMatchObject({ ok: true, changed: false });
    expect((await jobsFor(shop.establishmentId, t.id)).map((j) => j.minutes)).toEqual(RING_SCHEDULE_MINUTES);
  });

  it("queues rings only once even when ready is pressed twice at the same moment", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "6");
    const results = await Promise.all([markReady(app, shop.establishmentId, t.id), markReady(app, shop.establishmentId, t.id)]);
    expect(results.filter((r) => r.ok && r.changed)).toHaveLength(1);
    expect(await jobsFor(shop.establishmentId, t.id)).toHaveLength(RING_SCHEDULE_MINUTES.length);
  });

  it("only moves forward", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "8");
    await markReady(app, shop.establishmentId, t.id);
    await markHandedOver(app, shop.establishmentId, t.id);
    expect(await cancelTicket(app, shop.establishmentId, t.id)).toEqual({ ok: false, reason: "invalid_state" });
    expect((await markReady(app, shop.establishmentId, t.id)).ok).toBe(true); // already past ready: no-op
    const c = await ticket(shop, "9");
    await cancelTicket(app, shop.establishmentId, c.id);
    expect(await markReady(app, shop.establishmentId, c.id)).toEqual({ ok: false, reason: "invalid_state" });
    expect(await markHandedOver(app, shop.establishmentId, c.id)).toEqual({ ok: false, reason: "invalid_state" });
  });

  it("also enforces the order in the database itself", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "10");
    // "seen" only follows "ready": the customer can only see a ring that was sent.
    const code = await withTenant(app, shop.establishmentId, (c) =>
      c.query("update tickets set status = 'seen' where id = $1", [t.id]).then(
        () => undefined,
        (e: { code: string }) => e.code,
      ),
    );
    expect(code).toBe("23514");
  });

  it("hands an order over straight from waiting: no ring, no ready event, and it stays final", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "12");
    const handed = await markHandedOver(app, shop.establishmentId, t.id);
    expect(handed).toMatchObject({ ok: true, changed: true, ticket: { status: "handed_over", readyAt: null } });
    if (!handed.ok) throw new Error("expected a handover");
    expect(handed.ticket.handedOverAt).not.toBeNull();
    expect(await jobsFor(shop.establishmentId, t.id)).toHaveLength(0);
    // A late "ready" from the POS changes nothing; the order cannot be cancelled after collection.
    expect(await markReady(app, shop.establishmentId, t.id)).toMatchObject({ ok: true, changed: false });
    expect(await cancelTicket(app, shop.establishmentId, t.id)).toEqual({ ok: false, reason: "invalid_state" });
  });

  it("keeps a staff member's branch limit when a branch is given", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "11");
    expect(await markReady(app, shop.establishmentId, t.id, { branchId: shop.otherBranchId })).toEqual({ ok: false, reason: "not_found" });
  });

  it("lists today's tickets for one branch, active first", async () => {
    const shop = await newShop();
    const a = await ticket(shop, "1");
    const b = await ticket(shop, "2");
    await markReady(app, shop.establishmentId, a.id);
    await markHandedOver(app, shop.establishmentId, a.id);
    const list = await listTodayTickets(app, shop.establishmentId, shop.branchId);
    expect(list.map((t) => [t.number, t.status])).toEqual([
      ["2", "waiting"],
      ["1", "handed_over"],
    ]);
    expect(b.publicToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});

describe("customer page", () => {
  beforeEach(drainDueJobs);

  it("shows only number, status and shop through the token, and nothing for a wrong token", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "42");
    const view = await getCustomerTicket(app, t.publicToken);
    expect(view).toEqual({
      number: "42",
      status: "waiting",
      establishmentName: "مطعم",
      establishmentSlug: expect.any(String),
      branchName: "النهضة",
      branchMapsUrl: null,
      canRate: false,
      rated: false,
      googleReviewUrl: null,
      loyalty: null,
      coming: false,
      online: false,
      orderType: "pickup",
      tableLabel: null,
      arrived: false,
      expectedAt: null,
      lines: [],
      subtotal: null,
      discount: "0.00",
      total: null,
      paid: false,
      cancelReason: null,
      lang: "ar",
    });
    expect(await getCustomerTicket(app, "A".repeat(22))).toBeNull();
    expect(await getCustomerTicket(app, "short")).toBeNull();
  });

  it("the token lookup exposes no other ticket", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "50");
    await ticket(shop, "51");
    const client = await app.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.lookup_ticket_token', $1, true)", [t.publicToken]);
      const { rows } = await client.query("select number from tickets");
      const subs = await client.query("select 1 from push_subscriptions");
      await client.query("rollback");
      expect(rows).toEqual([{ number: "50" }]);
      expect(subs.rowCount).toBe(0);
    } finally {
      client.release();
    }
  });

  it("stops re-rings once the customer has seen the ready page", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "60");
    expect(await addPushSubscription(app, t.publicToken, sub(1))).toEqual({ ok: true });
    await markReady(app, shop.establishmentId, t.id);
    await withTenant(app, shop.establishmentId, (c) =>
      c.query("update jobs set run_at = now() where ticket_id = $1 and run_at <= now() + interval '10 seconds'", [t.id]),
    );
    const pusher = new RecordingPusher();
    await processDueJobs(worker, pusher);
    expect(pusher.sent).toHaveLength(1);
    expect(pusher.sent[0].message.title).toContain("60");

    expect(await markSeenByCustomer(app, t.publicToken)).toBe(true);
    await makeJobsDue(shop.establishmentId, t.id);
    await processDueJobs(worker, pusher);
    expect(pusher.sent).toHaveLength(1); // re-rings ran but sent nothing
    expect((await jobsFor(shop.establishmentId, t.id)).every((j) => j.done)).toBe(true);
  });

  it("\"on my way\" works only once the order is ready, stops re-rings and keeps its first time", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "63");
    const mine = sub(63);
    expect(await addPushSubscription(app, t.publicToken, mine)).toEqual({ ok: true });
    expect(await markComing(app, t.publicToken)).toBe(false); // still being prepared
    expect((await getCustomerTicket(app, t.publicToken))?.coming).toBe(false);

    await markReady(app, shop.establishmentId, t.id);
    expect(await markComing(app, t.publicToken)).toBe(true);
    const view = await getCustomerTicket(app, t.publicToken);
    expect(view).toMatchObject({ status: "seen", coming: true });
    const first = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ coming_at: Date }>("select coming_at from tickets where id = $1", [t.id]),
    );
    expect(await markComing(app, t.publicToken)).toBe(true); // a second tap changes nothing
    const second = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ coming_at: Date }>("select coming_at from tickets where id = $1", [t.id]),
    );
    expect(second.rows[0].coming_at).toEqual(first.rows[0].coming_at);

    await makeJobsDue(shop.establishmentId, t.id);
    const pusher = new RecordingPusher();
    await processDueJobs(worker, pusher);
    // Counts as seen: the subscribed phone gets no ring at all.
    expect(pusher.sent.filter((x) => x.target.endpoint === mine.endpoint)).toHaveLength(0);
    expect((await jobsFor(shop.establishmentId, t.id)).every((j) => j.done)).toBe(true);

    await markHandedOver(app, shop.establishmentId, t.id);
    expect(await markComing(app, t.publicToken)).toBe(false);
    expect(await markComing(app, "A".repeat(22))).toBe(false);
  });

  it("limits subscriptions and refuses them after the order is collected", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "61");
    for (let i = 0; i < 5; i++) expect(await addPushSubscription(app, t.publicToken, sub(i))).toEqual({ ok: true });
    expect(await addPushSubscription(app, t.publicToken, sub(9))).toEqual({ ok: false, reason: "too_many" });
    const u = await ticket(shop, "62");
    await markReady(app, shop.establishmentId, u.id);
    await markHandedOver(app, shop.establishmentId, u.id);
    expect(await addPushSubscription(app, u.publicToken, sub(1))).toEqual({ ok: false, reason: "closed" });
  });
});

describe("worker", () => {
  beforeEach(drainDueJobs);

  it("rings every device, drops subscriptions the push service says are gone, and uses a per-ticket topic", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "70");
    const keep = sub(1);
    const gone = sub(2);
    await addPushSubscription(app, t.publicToken, keep);
    await addPushSubscription(app, t.publicToken, gone);
    await markReady(app, shop.establishmentId, t.id);
    const pusher = new RecordingPusher((target) => (target.endpoint === gone.endpoint ? "gone" : "sent"));
    await processDueJobs(worker, pusher);
    expect(pusher.sent.map((s) => s.topic)).toEqual([t.id.replaceAll("-", ""), t.id.replaceAll("-", "")]);
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ endpoint: string }>("select endpoint from push_subscriptions where ticket_id = $1", [t.id]),
    );
    expect(rows.map((r) => r.endpoint)).toEqual([keep.endpoint]);
  });

  it("retries a failed ring later instead of dropping it", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "71");
    await addPushSubscription(app, t.publicToken, sub(1));
    await markReady(app, shop.establishmentId, t.id);
    await processDueJobs(worker, new RecordingPusher(() => "fail"));
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ attempts: number; done: boolean; err: string }>(
        "select attempts, done_at is not null as done, last_error as err from jobs where ticket_id = $1 order by run_at limit 1",
        [t.id],
      ),
    );
    expect(rows[0]).toMatchObject({ attempts: 1, done: false });
    expect(rows[0].err).toContain("push failed");
  });

  it("never hands the same job to two workers", async () => {
    const shop = await newShop();
    const tickets = await Promise.all(["80", "81", "82", "83"].map((n) => ticket(shop, n)));
    for (const t of tickets) {
      await addPushSubscription(app, t.publicToken, sub(1));
      await markReady(app, shop.establishmentId, t.id);
    }
    const a = new RecordingPusher();
    const b = new RecordingPusher();
    await Promise.all([processDueJobs(worker, a, 2), processDueJobs(worker, b, 2), processDueJobs(worker, a, 2)]);
    const topics = [...a.sent, ...b.sent].map((s) => s.topic);
    expect(new Set(topics).size).toBe(topics.length);
  });

  it("clears customer names after 30 days", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "90");
    await owner.query("select set_config('app.establishment_id', $1, false)", [shop.establishmentId]);
    await owner.query("update tickets set created_at = now() - interval '31 days' where id = $1", [t.id]);
    expect(await clearOldTicketPii(worker)).toBeGreaterThanOrEqual(1);
    const { rows } = await withTenant(app, shop.establishmentId, (c) =>
      c.query("select customer_name, note, pii_cleared_at is not null as cleared from tickets where id = $1", [t.id]),
    );
    expect(rows[0]).toEqual({ customer_name: null, note: null, cleared: true });
  });

  it("deletes old login codes, expired sessions and finished jobs, and nothing newer", async () => {
    const shop = await newShop();
    const email = `cleanup-${randomUUID()}@example.com`;
    const user = await owner.query<{ id: string }>("insert into app_users (email) values ($1) returning id", [email]);
    const hash = (n: number) => Buffer.alloc(32, n);
    await owner.query(
      `insert into login_codes (email, code_hash, expires_at, created_at) values
         ($1, $2, now() - interval '3 days', now() - interval '3 days'),
         ($1, $3, now() + interval '10 minutes', now())`,
      [email, hash(1), hash(2)],
    );
    await owner.query(
      `insert into sessions (token_hash, user_id, expires_at) values
         ($1, $3, now() - interval '1 minute'), ($2, $3, now() + interval '1 day')`,
      [hash(3), hash(4), user.rows[0].id],
    );
    await owner.query("select set_config('app.establishment_id', $1, false)", [shop.establishmentId]);
    await owner.query(
      `insert into jobs (establishment_id, kind, done_at) values
         ($1, 'ticket_ready_push', now() - interval '8 days'), ($1, 'ticket_ready_push', now()),
         ($1, 'ticket_ready_push', null)`,
      [shop.establishmentId],
    );

    expect(await clearOldAuthRecords(worker)).toBeGreaterThanOrEqual(3);
    const left = await owner.query<{ codes: number; sessions: number; jobs: number }>(
      `select (select count(*)::int from login_codes where email = $1) as codes,
              (select count(*)::int from sessions where user_id = $2) as sessions,
              (select count(*)::int from jobs where establishment_id = $3) as jobs`,
      [email, user.rows[0].id, shop.establishmentId],
    );
    expect(left.rows[0]).toEqual({ codes: 1, sessions: 1, jobs: 2 });

    // The worker can delete these rows but never read a code or a session hash.
    for (const sql of ["select code_hash from login_codes", "select token_hash from sessions"]) {
      const outcome = await worker.query(sql).then(
        () => "allowed",
        (e: { code: string }) => e.code,
      );
      expect(outcome).toBe("42501");
    }
  });

  it("the worker role cannot touch menus or users", async () => {
    const menu = await worker.query("select count(*)::int as n from menu_items").then(
      () => "allowed",
      (e: { code: string }) => e.code,
    );
    const users = await worker.query("select 1 from app_users").then(
      () => "allowed",
      (e: { code: string }) => e.code,
    );
    expect([menu, users]).toEqual(["42501", "42501"]);
  });
});

describe("screens", () => {
  it("shows a branch's live tickets, hides names on the waiting screen, and stops working when revoked", async () => {
    const shop = await newShop();
    const t = await ticket(shop, "100");
    await createTicket(app, shop.establishmentId, input(shop.otherBranchId, "200"), "dashboard");
    const kitchen = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "kitchen", name: "المطبخ" });
    const waiting = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "waiting", name: "الصالة" });
    if (!kitchen.ok || !waiting.ok) throw new Error("setup");

    const k = await getScreenView(app, kitchen.token);
    expect(k?.tickets.map((x) => [x.number, x.customerName])).toEqual([["100", "محمد"]]);
    const w = await getScreenView(app, waiting.token);
    expect(w?.tickets.map((x) => [x.number, x.customerName])).toEqual([["100", null]]);

    expect(await markReadyFromScreen(app, waiting.token, t.id)).toEqual({ ok: false, reason: "forbidden" });
    expect(await markReadyFromScreen(app, kitchen.token, t.id)).toMatchObject({ ok: true, changed: true });

    const screens = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ id: string }>("select id from screens where kind = 'kitchen'"),
    );
    await revokeScreen(app, shop.establishmentId, screens.rows[0].id);
    expect(await getScreenView(app, kitchen.token)).toBeNull();
  });

  it("the counter screen shows only the newest open order of its branch, briefly, and cannot act", async () => {
    const shop = await newShop();
    const counter = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "counter", name: "الكاشير" });
    const kitchen = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "kitchen", name: "المطبخ" });
    if (!counter.ok || !kitchen.ok) throw new Error("setup");
    expect(await getScreenView(app, counter.token)).toMatchObject({ kind: "counter", tickets: [], counter: null });

    const older = await ticket(shop, "10");
    const newest = await ticket(shop, "11");
    await createTicket(app, shop.establishmentId, input(shop.otherBranchId, "12"), "dashboard");
    const test = await ticket(shop, "13");
    await withTenant(app, shop.establishmentId, (c) => c.query("update tickets set is_test = true where id = $1", [test.id]));

    const view = await getScreenView(app, counter.token);
    expect(view?.tickets).toEqual([]);
    expect(view?.counter).toEqual({ number: "11", publicToken: newest.publicToken });
    expect((await getScreenView(app, kitchen.token))?.counter).toBeNull();
    expect(await markReadyFromScreen(app, counter.token, newest.id)).toEqual({ ok: false, reason: "forbidden" });

    await markReady(app, shop.establishmentId, newest.id);
    expect((await getScreenView(app, counter.token))?.counter?.number).toBe("10");

    // Once its customer opens the order page, the code leaves the screen.
    const later = await ticket(shop, "14");
    expect((await getScreenView(app, counter.token))?.counter?.number).toBe("14");
    await getCustomerTicket(app, later.publicToken);
    expect((await getScreenView(app, counter.token))?.counter?.number).toBe("10");
    expect((await getCustomerTicket(app, later.publicToken))?.number).toBe("14");

    await withTenant(app, shop.establishmentId, (c) =>
      c.query("update tickets set created_at = now() - interval '4 minutes' where id = $1", [older.id]),
    );
    expect((await getScreenView(app, counter.token))?.counter).toBeNull();
  });

  it("a kitchen screen cannot act on another branch's ticket", async () => {
    const shop = await newShop();
    const other = await createTicket(app, shop.establishmentId, input(shop.otherBranchId, "300"), "dashboard");
    const kitchen = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "kitchen", name: "مطبخ" });
    if (!other.ok || !kitchen.ok) throw new Error("setup");
    expect(await markReadyFromScreen(app, kitchen.token, other.ticket.id)).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("event-driven runner (Cloudflare Workers)", () => {
  it("reports the first ring as due now, sends it, then points at the first re-ring", async () => {
    await drainDueJobs();
    const shop = await newShop();
    const t = await ticket(shop, "70");
    expect(await addPushSubscription(app, t.publicToken, sub(70))).toEqual({ ok: true });
    await markReady(app, shop.establishmentId, t.id);
    const readyBy = Date.now();

    const due = await nextDueAt(worker, false);
    expect(due).not.toBeNull();
    expect(due!.getTime()).toBeLessThanOrEqual(Date.now() + 1000);

    const pusher = new RecordingPusher();
    const next = await runDueWork(worker, { pusher, webhooks: null });
    expect(pusher.sent.filter((s) => s.message.title.includes("70"))).toHaveLength(1);
    // Everything due was sent; the next item is this ticket's re-ring one minute on (or an earlier one).
    expect(next).not.toBeNull();
    expect(next!.getTime()).toBeGreaterThan(Date.now() - 1000);
    expect(next!.getTime()).toBeLessThanOrEqual(readyBy + 60_000 + 1000);
  });

  it("counts a claimed job from when its lock expires", async () => {
    await drainDueJobs();
    const shop = await newShop();
    const t = await ticket(shop, "71");
    await markReady(app, shop.establishmentId, t.id);
    // Claim the due ring without finishing it, as a crashed runner would.
    await worker.query(
      "update jobs set locked_until = now() + interval '45 seconds' where ticket_id = $1 and run_at <= now()",
      [t.id],
    );
    // Without the lock this ring would be due now; other tests may leave items due sooner than 45 s.
    const next = await nextDueAt(worker, false);
    expect(next!.getTime()).toBeGreaterThan(Date.now() + 1000);
    await worker.query("update jobs set locked_until = null where ticket_id = $1", [t.id]);
    await drainDueJobs();
  });
});
