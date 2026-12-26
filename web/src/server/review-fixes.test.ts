import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { newTestShop, type TestShop } from "../test/shop";
import { authenticateApiKey, createApiKey } from "./api-keys";
import { closeBranch, reopenBranch } from "./branch-settings";
import { withTenant } from "./db/tenant";
import { setDeletionRequested } from "./establishments";
import { MAX_UNACCEPTED, placeOrder, placeOrderSchema } from "./orders";
import { visitorKey } from "./public-rate";
import { addBranch, staffInputSchema } from "./staff";
import { callService, listOpenCalls, listTables, removeTable } from "./tables";
import { getCustomerTicket, listTodayTickets } from "./tickets";
import { expireUnansweredOrders, runHourlyCleanup } from "./worker";

// One test for each finding of the independent review of 2026-12-26.

let app: Pool;
let worker: Pool;
let owner: Client;
let shop: TestShop;
const visitor = (id: string) => visitorKey(Buffer.from("x".repeat(32)), id, "198.51.100.7");
const inShop = <T extends object>(sql: string, params: unknown[] = [], id = shop.id) => withTenant(app, id, async (c) => (await c.query<T>(sql, params)).rows);

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 6 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 2 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});
afterAll(() => Promise.all([app.end(), worker.end(), owner.end()]));
beforeEach(async () => {
  shop = await newTestShop(app);
});

async function place(over: Record<string, unknown> = {}, at = shop) {
  return placeOrder(app, at.slug, placeOrderSchema.parse({ key: randomUUID(), branchId: at.branchId, type: "pickup", lines: [{ itemId: at.latte, sizeId: null, addonIds: [at.whole], quantity: 1 }], expectedTotal: 1750, ...over }), visitor);
}
const age = (hours: number, id = shop.id) => inShop("update tickets set created_at = now() - make_interval(hours => $1), business_date = business_date - 1 where status = 'placed'", [hours], id);

describe("orders nobody answered", () => {
  it("do not keep the branch closed to new ones", async () => {
    await inShop(
      `insert into tickets (establishment_id, branch_id, business_date, number, public_token, created_via, status, created_at)
       select $1::uuid, $2::uuid, current_date - 1, 'Z' || n, substr(md5(n::text || $1::uuid::text), 1, 22), 'online', 'placed', now() - interval '13 hours' from generate_series(1, $3::int) n`,
      [shop.id, shop.branchId, MAX_UNACCEPTED],
    );
    expect(await place()).toMatchObject({ ok: true });
  });

  it("stay on the board when the business day turns, until they are cancelled", async () => {
    await place();
    await age(2);
    expect((await listTodayTickets(app, shop.id, shop.branchId)).map((t) => t.status)).toEqual(["placed"]);
  });

  it("are cancelled after 12 hours, giving back the promo use of their own shop only", async () => {
    const other = await newTestShop(app);
    for (const s of [shop, other]) await inShop("insert into promo_codes (establishment_id, code, kind, value) values ($1, 'SAVE5', 'amount', 5)", [s.id], s.id);
    const old = await place({ promo: "SAVE5", expectedTotal: 1250 });
    await place({ promo: "SAVE5", expectedTotal: 1250 }, other);
    if (!old.ok) throw new Error("not placed");
    await inShop("insert into webhook_endpoints (establishment_id, url) values ($1, 'https://pos.example.com/hook')", [shop.id]);
    await age(13);
    await expireUnansweredOrders(worker);
    expect(await getCustomerTicket(app, old.token)).toMatchObject({ status: "cancelled", cancelReason: "لم يرد المحل على الطلب" });
    expect(await inShop("select uses from promo_codes")).toEqual([{ uses: 0 }]);
    expect(await inShop("select uses from promo_codes", [], other.id)).toEqual([{ uses: 1 }]);
    expect(await inShop("select status from tickets", [], other.id)).toEqual([{ status: "placed" }]);
    expect(await inShop("select event_type from webhook_deliveries")).toEqual([{ event_type: "ticket.cancelled" }]);
  });
});

describe("a shop that is suspended or leaving", () => {
  it("has no working API key, and gets it back afterwards", async () => {
    const made = await createApiKey(app, shop.id, { name: "كاشير", branchId: shop.branchId, isTest: false });
    if (!made.ok) throw new Error(made.reason);
    const header = `Bearer ${made.key}`;
    const ownerId = (await app.query<{ id: string }>("select auth_upsert_user($1) as id", [`${randomUUID()}@example.com`])).rows[0].id;
    expect((await authenticateApiKey(app, header)).ok).toBe(true);
    await inShop("update establishments set suspended_at = now() where id = $1", [shop.id]);
    expect(await authenticateApiKey(app, header)).toEqual({ ok: false, reason: "unauthorized" });
    await inShop("update establishments set suspended_at = null where id = $1", [shop.id]);
    await setDeletionRequested(app, shop.id, ownerId, true);
    expect(await authenticateApiKey(app, header)).toEqual({ ok: false, reason: "unauthorized" });
    await setDeletionRequested(app, shop.id, ownerId, false);
    expect((await authenticateApiKey(app, header)).ok).toBe(true);
  });
});

describe("branches and tables", () => {
  it("cannot be reopened past the plan's limit", async () => {
    const ownerId = (await app.query<{ id: string }>("select auth_upsert_user($1) as id", [`${randomUUID()}@example.com`])).rows[0].id;
    await owner.query("insert into platform_admins (user_id) values ($1)", [ownerId]);
    await owner.query("begin");
    await owner.query("select set_config('app.user_id', $1, true), set_config('app.platform', '1', true)", [ownerId]);
    const plan = await owner.query<{ id: string }>("insert into plans (name_ar, monthly_price, max_branches) values ('فرعان', 1, 2) returning id");
    await owner.query("insert into subscriptions (establishment_id, plan_id) values ($1, $2)", [shop.id, plan.rows[0].id]);
    await owner.query("commit");
    expect(await closeBranch(app, shop.id, shop.otherBranchId, ownerId)).toBe("ok");
    expect((await addBranch(app, shop.id, { name: "ثالث", timezone: "Asia/Riyadh", dayStartsAt: "04:00" })).ok).toBe(true);
    expect(await reopenBranch(app, shop.id, shop.otherBranchId, ownerId)).toBe("too_many");
  });

  it("a manager naming another branch's table leaves its calls open", async () => {
    await callService(app, shop.slug, shop.tableCode, "bill", visitor);
    const [table] = await listTables(app, shop.id, shop.branchId);
    expect(await removeTable(app, shop.id, shop.otherBranchId, table.id)).toBe(false);
    expect(await listOpenCalls(app, shop.id, shop.branchId)).toHaveLength(1);
  });
});

it("the shared demo accounts cannot be added to a real shop's team", () => {
  const input = { role: "cashier", branchId: randomUUID() };
  expect(staffInputSchema.safeParse({ ...input, email: "owner@demo-cafe.invalid" }).success).toBe(false);
  expect(staffInputSchema.safeParse({ ...input, email: "real@example.com" }).success).toBe(true);
});

it("one clean-up step that fails does not stop the others", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  await place();
  await age(13);
  const broken = new Proxy(worker, {
    get(target, name) {
      if (name === "query") return (sql: string, params?: unknown[]) => (sql.includes("api_idempotency") ? Promise.reject(new Error("down")) : target.query(sql, params));
      const value = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  expect(await runHourlyCleanup(broken)).toEqual({ failed: ["API records"] });
  expect(await inShop("select status from tickets")).toEqual([{ status: "cancelled" }]);
  quiet.mockRestore();
});
