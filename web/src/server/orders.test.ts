import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { newTestShop, tableCode, type TestShop } from "../test/shop";
import { withTenant } from "./db/tenant";
import {
  MAX_UNACCEPTED,
  acceptOrder,
  cancelPlacedOrder,
  checkPromo,
  getOrdering,
  markArrived,
  placeOrder,
  placeOrderSchema,
  setPaid,
  type PlaceOrderInput,
} from "./orders";
import { createPromo, listPromos, promoDiscount, promoInputSchema } from "./promos";
import { PUBLIC_LIMITS, visitorKey } from "./public-rate";
import { cancelTicket, createScreen, createTicket, getCustomerTicket, getScreenView, listTodayTickets, markReady } from "./tickets";

let app: Pool;
let shop: TestShop;
const secret = Buffer.from("test-secret-that-is-long-enough-123");
const visitor = (ip: string) => (establishmentId: string) => visitorKey(secret, establishmentId, ip);

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 6 });
});
afterAll(() => app.end());
beforeEach(async () => {
  shop = await newTestShop(app);
});

const line = (over: Partial<PlaceOrderInput["lines"][number]> = {}) => ({ itemId: shop.latte, sizeId: null, addonIds: [shop.whole], quantity: 1, ...over });
const order = (over: Record<string, unknown> = {}): PlaceOrderInput =>
  placeOrderSchema.parse({ key: randomUUID(), branchId: shop.branchId, type: "pickup", lines: [line()], expectedTotal: 1750, ...over });
const place = (input: PlaceOrderInput, ip = "198.51.100.1") => placeOrder(app, shop.slug, input, visitor(ip));
const inShop = <T extends object>(sql: string, params: unknown[] = []) => withTenant(app, shop.id, async (c) => (await c.query<T>(sql, params)).rows);

async function placed(over: Record<string, unknown> = {}) {
  const result = await place(order(over));
  if (!result.ok) throw new Error(JSON.stringify(result));
  const [ticket] = await inShop<{ id: string }>("select id from tickets where public_token = $1", [result.token]);
  return { ...result, id: ticket.id };
}

describe("placing an order", () => {
  it("prices the order from the database and keeps what was ordered", async () => {
    const result = await place(
      order({
        lines: [line({ sizeId: shop.large, addonIds: [shop.shot, shop.oat], quantity: 2 }), line({ itemId: shop.cookie, addonIds: [] })],
        name: " سارة ",
        note: "بدون غطاء",
        expectedTotal: 2 * 2750 + 900,
        lang: "en",
      }),
    );
    expect(result).toMatchObject({ ok: true, number: "A1" });
    if (!result.ok) return;
    const view = await getCustomerTicket(app, result.token);
    expect(view).toMatchObject({ status: "placed", online: true, orderType: "pickup", subtotal: "64.00", discount: "0.00", total: "64.00", paid: false, lang: "en" });
    expect(view?.lines).toEqual([
      { nameAr: "لاتيه", nameEn: "Latte", options: [{ ar: "كبير", en: null }, { ar: "شوت إضافي", en: null }, { ar: "شوفان", en: null }], unitPrice: "27.50", quantity: 2 },
      { nameAr: "كوكيز", nameEn: "Cookie", options: [], unitPrice: "9.00", quantity: 1 },
    ]);
    const [ticket] = await listTodayTickets(app, shop.id, shop.branchId);
    expect(ticket).toMatchObject({ status: "placed", customerName: "سارة", note: "بدون غطاء", phones: 0 });
  });

  it("never trusts a total from the browser: a different one is sent back, and nothing is stored", async () => {
    expect(await place(order({ expectedTotal: 1 }))).toEqual({ ok: false, reason: "price_changed", total: 1750 });
    expect(await inShop("select 1 from tickets")).toEqual([]);
  });

  it("creates one order when the same one is sent twice, even at the same moment", async () => {
    const input = order();
    const results = await Promise.all([place(input), place(input), place(input)]);
    expect(new Set(results.map((r) => (r.ok ? r.token : r.reason))).size).toBe(1);
    expect(await place(input)).toEqual(results[0]);
    expect(await inShop("select 1 from tickets")).toHaveLength(1);
  });

  it("numbers orders one after another under concurrency, and skips a number the cashier typed", async () => {
    await createTicket(app, shop.id, { branchId: shop.branchId, number: "A2", customerName: null, note: null, externalRef: null }, "dashboard");
    const results = await Promise.all([1, 2, 3, 4].map(() => place(order())));
    expect(results.map((r) => (r.ok ? r.number : r.reason)).sort()).toEqual(["A1", "A3", "A4", "A5"]);
  });

  it("refuses what cannot be ordered: drafts, sold out (in the shop or this branch), a missing required choice, another shop's item", async () => {
    const other = await newTestShop(app);
    const unavailable = { ok: false, reason: "unavailable" };
    expect(await place(order({ lines: [line({ itemId: shop.draft, addonIds: [] })] }))).toEqual(unavailable);
    expect(await place(order({ lines: [line({ addonIds: [] })] }))).toEqual(unavailable);
    expect(await place(order({ lines: [line({ addonIds: [shop.whole, shop.oat] })] }))).toEqual(unavailable);
    expect(await place(order({ lines: [line({ itemId: other.cookie, addonIds: [] })] }))).toEqual(unavailable);
    expect(await place(order({ lines: [line({ addonIds: [other.whole] })] }))).toEqual(unavailable);

    await inShop("insert into item_sold_out (establishment_id, item_id, branch_id, until) values ($1, $2, $3, now() + interval '1 hour')", [shop.id, shop.latte, shop.branchId]);
    expect(await place(order())).toEqual(unavailable);
    expect(await place(order({ branchId: shop.otherBranchId }))).toMatchObject({ ok: true });
    await inShop("update menu_items set sold_out_until = now() + interval '1 hour' where id = $1", [shop.latte]);
    expect(await place(order({ branchId: shop.otherBranchId }))).toEqual(unavailable);
  });

  it("follows the branch's settings: off, paused, closed now, closed at the wanted time, order type", async () => {
    const set = (sql: string) => inShop(`update branches set ${sql} where id = $1`, [shop.branchId]);
    await set("orders_enabled = false");
    expect(await place(order())).toEqual({ ok: false, reason: "not_enabled" });
    await set("orders_enabled = true, orders_paused_until = now() + interval '20 minutes'");
    expect(await place(order())).toEqual({ ok: false, reason: "paused" });
    await set("orders_paused_until = null, hours = '[null,null,null,null,null,null,null]'");
    expect(await place(order())).toEqual({ ok: false, reason: "closed" });
    // Open now, for another hour only.
    const riyadh = (plusHours: number) => new Date(Date.now() + (3 + plusHours) * 3_600_000).toISOString().slice(11, 16);
    await set(`hours = (select jsonb_agg(jsonb_build_object('open', '${riyadh(-1)}', 'close', '${riyadh(1)}')) from generate_series(1, 7))`);
    expect(await place(order())).toMatchObject({ ok: true });
    expect(await place(order({ inMinutes: 120 }))).toEqual({ ok: false, reason: "closed" });
    await set("hours = null, order_types = '{table}'");
    expect(await place(order())).toEqual({ ok: false, reason: "type_not_allowed" });
    await set("closed_at = now()");
    expect(await place(order({ type: "table", tableCode: shop.tableCode }))).toEqual({ ok: false, reason: "not_enabled" });
  });

  it("takes a table order only with that branch's own table code", async () => {
    expect(await place(order({ type: "table" }))).toEqual({ ok: false, reason: "bad_table" });
    expect(await place(order({ type: "table", tableCode: tableCode() }))).toEqual({ ok: false, reason: "bad_table" });
    expect(await place(order({ type: "table", tableCode: shop.tableCode, branchId: shop.otherBranchId }))).toEqual({ ok: false, reason: "bad_table" });
    const other = await newTestShop(app);
    expect(await place(order({ type: "table", tableCode: other.tableCode }))).toEqual({ ok: false, reason: "bad_table" });

    const ok = await placed({ type: "table", tableCode: shop.tableCode });
    expect(await getCustomerTicket(app, ok.token)).toMatchObject({ orderType: "table", tableLabel: "5" });
    await inShop("update dining_tables set removed_at = now()");
    expect(await place(order({ type: "table", tableCode: shop.tableCode }))).toEqual({ ok: false, reason: "bad_table" });
  });

  it("needs the car's description for a car order, and lets the customer say they arrived", async () => {
    expect(await place(order({ type: "car" }))).toEqual({ ok: false, reason: "car_required" });
    const car = await placed({ type: "car", car: "كامري بيضاء 1234" });
    expect(await markArrived(app, car.token)).toBe(false); // not accepted yet
    await acceptOrder(app, shop.id, car.id);
    expect(await markArrived(app, car.token)).toBe(true);
    const [ticket] = await listTodayTickets(app, shop.id, shop.branchId);
    expect(ticket).toMatchObject({ carDetails: "كامري بيضاء 1234" });
    expect(ticket.arrivedAt).not.toBeNull();
    // A pickup order has no "outside".
    const pickup = await placed();
    await acceptOrder(app, shop.id, pickup.id);
    expect(await markArrived(app, pickup.token)).toBe(false);
  });

  it("stops a flood from one visitor without stopping another, and a pile of unaccepted orders", async () => {
    await inShop(
      "insert into public_rate (establishment_id, action, visitor, window_start, requests) values ($1, 'order', $2, date_bin('10 minutes', now(), timestamptz '2026-01-01'), $3)",
      [shop.id, visitor("203.0.113.9")(shop.id), PUBLIC_LIMITS.order],
    );
    expect(await place(order(), "203.0.113.9")).toEqual({ ok: false, reason: "rate_limited" });
    expect(await place(order(), "203.0.113.10")).toMatchObject({ ok: true });
    await inShop(
      `insert into tickets (establishment_id, branch_id, business_date, number, public_token, created_via, status)
       select $1, $2, current_date, 'X' || n, lpad(n::text, 22, 'x'), 'online', 'placed' from generate_series(1, $3) n`,
      [shop.id, shop.branchId, MAX_UNACCEPTED],
    );
    expect(await place(order(), "203.0.113.10")).toEqual({ ok: false, reason: "busy" });
  });

  it("hides a suspended shop from ordering and from the menu", async () => {
    await inShop("update establishments set suspended_at = now()");
    expect(await place(order())).toEqual({ ok: false, reason: "not_found" });
    expect(await getOrdering(app, shop.slug, null)).toBeNull();
  });
});

describe("the shop's side", () => {
  it("accepts once, then prepares as usual; an order not accepted can be neither ready nor paid", async () => {
    const o = await placed();
    expect(await markReady(app, shop.id, o.id)).toEqual({ ok: false, reason: "invalid_state" });
    expect(await setPaid(app, shop.id, o.id, "cash")).toBe(false);
    const both = await Promise.all([acceptOrder(app, shop.id, o.id), acceptOrder(app, shop.id, o.id)]);
    expect(both.filter((r) => r.ok && r.changed)).toHaveLength(1);
    expect(await setPaid(app, shop.id, o.id, "card")).toBe(true);
    expect(await markReady(app, shop.id, o.id)).toMatchObject({ ok: true, changed: true });
    expect(await getCustomerTicket(app, o.token)).toMatchObject({ status: "ready", paid: true });
  });

  it("accepts by itself when the branch is set so", async () => {
    await inShop("update branches set auto_accept = true, prep_minutes = 12 where id = $1", [shop.branchId]);
    const view = await getCustomerTicket(app, (await placed()).token);
    expect(view?.status).toBe("waiting");
    expect(Math.round((view!.expectedAt!.getTime() - Date.now()) / 60_000)).toBe(12);
  });

  it("refuses with a reason the customer sees; the customer can only cancel before acceptance", async () => {
    const refused = await placed();
    await cancelTicket(app, shop.id, refused.id, {}, "نفدت القهوة");
    expect(await getCustomerTicket(app, refused.token)).toMatchObject({ status: "cancelled", cancelReason: "نفدت القهوة" });
    const mine = await placed();
    expect(await cancelPlacedOrder(app, mine.token)).toBe(true);
    expect(await cancelPlacedOrder(app, mine.token)).toBe(false);
    const accepted = await placed();
    await acceptOrder(app, shop.id, accepted.id);
    expect(await cancelPlacedOrder(app, accepted.token)).toBe(false);
  });

  it("keeps staff to their branch and shops apart", async () => {
    const other = await newTestShop(app);
    const o = await placed();
    expect(await acceptOrder(app, shop.id, o.id, { branchId: shop.otherBranchId })).toEqual({ ok: false, reason: "not_found" });
    expect(await acceptOrder(app, other.id, o.id)).toEqual({ ok: false, reason: "not_found" });
    expect(await setPaid(app, other.id, o.id, "cash")).toBe(false);
  });

  it("shows the kitchen what to make and where it goes, only once accepted; the hall sees numbers", async () => {
    const kitchen = await createScreen(app, shop.id, { branchId: shop.branchId, kind: "kitchen", name: "البار" });
    const hall = await createScreen(app, shop.id, { branchId: shop.branchId, kind: "waiting", name: "الصالة" });
    const counter = await createScreen(app, shop.id, { branchId: shop.branchId, kind: "counter", name: "الكاشير" });
    if (!kitchen.ok || !hall.ok || !counter.ok) throw new Error("screens");
    const o = await placed({ type: "table", tableCode: shop.tableCode, name: "سارة" });
    expect((await getScreenView(app, kitchen.token))?.tickets).toEqual([]);
    await acceptOrder(app, shop.id, o.id);
    expect((await getScreenView(app, kitchen.token))?.tickets).toMatchObject([
      { number: "A1", tableLabel: "5", customerName: "سارة", lines: [{ nameAr: "لاتيه", quantity: 1, options: [{ ar: "عادي" }, { ar: "كامل الدسم" }] }] },
    ]);
    // The hall does not call an order that is brought to its table; it shows a pickup order's number and nothing else.
    expect((await getScreenView(app, hall.token))?.tickets).toEqual([]);
    const pickup = await placed({ name: "نورة", note: "بدون سكر" });
    await acceptOrder(app, shop.id, pickup.id);
    expect((await getScreenView(app, hall.token))?.tickets).toMatchObject([{ number: "A2", customerName: null, note: null, lines: [] }]);
    // Its customer already has the page on their phone: no QR for others to scan.
    expect((await getScreenView(app, counter.token))?.counter).toBeNull();
  });
});

describe("promo codes", () => {
  const promo = (over: Record<string, string> = {}) =>
    createPromo(app, shop.id, promoInputSchema.parse({ code: "welcome", kind: "percent", value: "10", minTotal: "", maxDiscount: "", endsOn: "", maxUses: "", ...over }));

  it("takes a percentage off, rounded down, and records it on the order", async () => {
    expect(await promo({ value: "15" })).toEqual({ ok: true });
    expect(await checkPromo(app, shop.slug, " Welcome ", 1750, visitor("1.1.1.1"))).toEqual({ ok: true, discount: 262 });
    const o = await placed({ promo: "welcome", expectedTotal: 1750 - 262 });
    expect(await getCustomerTicket(app, o.token)).toMatchObject({ subtotal: "17.50", discount: "2.62", total: "14.88" });
  });

  it("gives the last use to one order only, and gives it back when that order is cancelled", async () => {
    await promo({ kind: "amount", value: "5", maxUses: "1" });
    const input = () => order({ promo: "WELCOME", expectedTotal: 1250 });
    const results = await Promise.all([place(input()), place(input()), place(input())]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([1, 2].map(() => ({ ok: false, reason: "promo", problem: "used_up" })));
    const winner = results.find((r) => r.ok) as { token: string };
    expect(await cancelPlacedOrder(app, winner.token)).toBe(true);
    expect((await listPromos(app, shop.id))[0].uses).toBe(0);
    expect(await place(input())).toMatchObject({ ok: true });
  });

  it("explains why a code does not work, and never crosses shops", async () => {
    await promo({ minTotal: "50" });
    const check = (code: string, subtotal: number, slug = shop.slug) => checkPromo(app, slug, code, subtotal, visitor("1.1.1.1"));
    expect(await check("WELCOME", 1750)).toEqual({ ok: false, problem: "below_minimum" });
    expect(await check("NOPE", 9000)).toEqual({ ok: false, problem: "unknown" });
    await inShop("update promo_codes set ends_at = now() - interval '1 minute'");
    expect(await check("WELCOME", 9000)).toEqual({ ok: false, problem: "expired" });
    const other = await newTestShop(app);
    await inShop("update promo_codes set ends_at = null");
    expect(await check("WELCOME", 9000, other.slug)).toEqual({ ok: false, problem: "unknown" });
  });

  it("never takes off more than the order or the ceiling", () => {
    expect(promoDiscount({ kind: "amount", value: "50.00", maxDiscount: null }, 1750)).toBe(1750);
    expect(promoDiscount({ kind: "percent", value: "100.00", maxDiscount: "20.00" }, 9000)).toBe(2000);
    expect(promoDiscount({ kind: "percent", value: "12.50", maxDiscount: null }, 999)).toBe(124);
  });

  it("refuses bad codes from the owner", async () => {
    const parse = (over: Record<string, string>) => promoInputSchema.safeParse({ code: "OK123", kind: "percent", value: "10", ...over }).success;
    expect(parse({})).toBe(true);
    for (const bad of ([{ code: "a b" }, { code: "كود" }, { value: "0" }, { value: "101" }, { value: "-5" }, { maxUses: "0" }, { endsOn: "2026-13-01" }] as unknown as Record<string, string>[])) expect(parse(bad)).toBe(false);
    expect(await promo({ endsOn: "2020-01-01" })).toEqual({ ok: false, reason: "past" });
    await promo();
    expect(await promo()).toEqual({ ok: false, reason: "duplicate" });
  });
});

describe("what the menu page offers", () => {
  it("lists open branches that take orders, the table, and what is sold out where", async () => {
    await inShop("update branches set orders_enabled = false where id = $1", [shop.otherBranchId]);
    await inShop("insert into item_sold_out (establishment_id, item_id, branch_id, until) values ($1, $2, $3, now() + interval '1 hour')", [shop.id, shop.cookie, shop.branchId]);
    const ordering = await getOrdering(app, shop.slug, shop.tableCode);
    expect(ordering?.branches).toMatchObject([{ id: shop.branchId, types: ["pickup", "table", "car"], paused: false, state: { open: true }, soldOut: [shop.cookie] }]);
    expect(ordering?.table).toEqual({ code: shop.tableCode, label: "5", branchId: shop.branchId, ordersHere: true });
    expect((await getOrdering(app, shop.slug, "x"))?.table).toBeNull();
    const other = await newTestShop(app);
    expect((await getOrdering(app, shop.slug, other.tableCode))?.table).toBeNull();
  });
});
