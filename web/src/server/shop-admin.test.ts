import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { newTestShop, type TestShop } from "../test/shop";
import { closeBranch, getBranchSettings, orderingInputSchema, pauseOrders, reopenBranch, saveHours, saveOrdering } from "./branch-settings";
import { campaignStatus, sendCampaign, subscribeCard, unsubscribeCard } from "./campaigns";
import { withTenant } from "./db/tenant";
import { listBranches, setDeletionRequested, updateShop } from "./establishments";
import { createCard, findCardByCode, getCardByToken, linkTicketToCard, redeemReward, saveProgram } from "./loyalty";
import { addPastedItems, createGroup, listStock, moveRow, setBranchSoldOut, updateGroup, updateOption } from "./menu-options";
import { addOption, getMenu, getPublicMenu } from "./menu";
import { placeOrder, placeOrderSchema } from "./orders";
import { addInvoice, archivePlan, isPlatformAdmin, listPlans, listPublishedPlans, listShops, ownSubscription, savePlan, saveSubscription, setSuspended, settleInvoice, shopInvoices } from "./platform-admin";
import { visitorKey } from "./public-rate";
import { getReport } from "./reports";
import { addBranch, addStaff, listStaff, transferOwnership, updateStaff } from "./staff";
import { addTables, callService, finishCall, listOpenCalls, listTables, removeTable, renameTable } from "./tables";
import { createTicket, markHandedOver, markReady, addPushSubscription, type Ticket } from "./tickets";
import { eraseLeavingShops, processDueJobs, type PushMessage, type PushTarget, type Pusher } from "./worker";

let app: Pool;
let worker: Pool;
let owner: Client;
let shop: TestShop;
let ownerId: string;
const visitor = (id: string) => visitorKey(Buffer.from("x".repeat(32)), id, "198.51.100.1");

async function user(email: string): Promise<string> {
  const { rows } = await app.query<{ id: string }>("select auth_upsert_user($1) as id", [email]);
  return rows[0].id;
}
const inShop = <T extends object>(sql: string, params: unknown[] = []) => withTenant(app, shop.id, async (c) => (await c.query<T>(sql, params)).rows);

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 6 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 2 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
});
afterAll(() => Promise.all([app.end(), worker.end(), owner.end()]));
beforeEach(async () => {
  shop = await newTestShop(app);
  ownerId = await user(`${randomUUID()}@example.com`);
  await inShop("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [shop.id, ownerId]);
});

class Recorder implements Pusher {
  sent: PushMessage[] = [];
  constructor(private readonly outcome: "sent" | "fail" | "gone" = "sent") {}
  async send(_: PushTarget, message: PushMessage) {
    if (this.outcome === "fail") throw new Error("push service down");
    if (this.outcome === "sent") this.sent.push(message);
    return this.outcome;
  }
}
const device = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
async function drain() {
  while ((await processDueJobs(worker, new Recorder(), 100)) > 0) {
    // other tests' rings
  }
}
async function ticket(number: string, total?: string): Promise<Ticket> {
  const r = await createTicket(app, shop.id, { branchId: shop.branchId, number, customerName: null, note: null, externalRef: null, total }, "dashboard");
  if (!r.ok) throw new Error(r.reason);
  return r.ticket;
}

describe("a failed ring", () => {
  it("is shown on the ticket, and cleared when a later ring gets through", async () => {
    await drain();
    const t = await ticket("7");
    await addPushSubscription(app, t.publicToken, device());
    await markReady(app, shop.id, t.id);
    await processDueJobs(worker, new Recorder("fail"), 100);
    const state = () => inShop<{ sent: boolean; failed: boolean }>("select ring_sent_at is not null as sent, ring_failed_at is not null as failed from tickets where id = $1", [t.id]);
    expect(await state()).toEqual([{ sent: false, failed: true }]);
    await inShop("update jobs set run_at = now() where ticket_id = $1 and done_at is null", [t.id]);
    await processDueJobs(worker, new Recorder(), 100);
    expect(await state()).toEqual([{ sent: true, failed: false }]);
  });
});

describe("tables", () => {
  it("adds, renames and removes; the same names twice add nothing; the list is in number order", async () => {
    expect(await addTables(app, shop.id, shop.branchId, ["10", "2", "5", "VIP"])).toEqual({ ok: true, added: 3, skipped: 1 });
    const tables = await listTables(app, shop.id, shop.branchId);
    expect(tables.map((t) => t.label)).toEqual(["2", "5", "10", "VIP"]);
    expect(await renameTable(app, shop.id, shop.branchId, tables[0].id, "5")).toEqual({ ok: false, reason: "duplicate" });
    expect(await renameTable(app, shop.id, shop.branchId, tables[0].id, "3")).toEqual({ ok: true });
    expect(await removeTable(app, shop.id, shop.otherBranchId, tables[0].id)).toBe(false);
    expect(await removeTable(app, shop.id, shop.branchId, tables[0].id)).toBe(true);
    expect(await callService(app, shop.slug, tables[0].code, "waiter", visitor)).toBe("not_found");
  });

  it("takes one open call of each kind per table, for that branch only", async () => {
    await Promise.all([1, 2, 3].map(() => callService(app, shop.slug, shop.tableCode, "waiter", visitor)));
    expect(await callService(app, shop.slug, shop.tableCode, "bill", visitor)).toBe("ok");
    const calls = await listOpenCalls(app, shop.id, shop.branchId);
    expect(calls.map((c) => [c.kind, c.table])).toEqual([["waiter", "5"], ["bill", "5"]]);
    expect(await listOpenCalls(app, shop.id, shop.otherBranchId)).toEqual([]);
    expect(await finishCall(app, shop.id, shop.otherBranchId, calls[0].id)).toBe(false);
    expect(await finishCall(app, shop.id, shop.branchId, calls[0].id)).toBe(true);
    expect(await callService(app, shop.slug, shop.tableCode, "waiter", visitor)).toBe("ok");
    const other = await newTestShop(app);
    expect(await callService(app, other.slug, shop.tableCode, "waiter", visitor)).toBe("not_found");
  });
});

describe("branch settings", () => {
  it("saves ordering and hours, pauses and resumes", async () => {
    const input = orderingInputSchema.parse({ enabled: true, types: ["car", "pickup"], autoAccept: true, prepMinutes: "15" });
    expect(await saveOrdering(app, shop.id, shop.branchId, input)).toBe(true);
    const hours = Array.from({ length: 7 }, () => ({ open: "08:00", close: "02:00" }));
    await saveHours(app, shop.id, shop.branchId, hours);
    await pauseOrders(app, shop.id, shop.branchId, 30);
    const settings = await getBranchSettings(app, shop.id, shop.branchId);
    expect(settings).toMatchObject({ ordersEnabled: true, orderTypes: ["pickup", "car"], autoAccept: true, prepMinutes: 15, hours });
    expect(settings?.pausedUntil).not.toBeNull();
    await pauseOrders(app, shop.id, shop.branchId, null);
    expect((await getBranchSettings(app, shop.id, shop.branchId))?.pausedUntil).toBeNull();
    expect(orderingInputSchema.safeParse({ enabled: true, types: [], autoAccept: false, prepMinutes: "" }).success).toBe(false);
    const other = await newTestShop(app);
    expect(await getBranchSettings(app, other.id, shop.branchId)).toBeNull();
  });

  it("closes a branch only when it has no orders in progress and is not the last one; it can be reopened", async () => {
    const t = await ticket("1");
    expect(await closeBranch(app, shop.id, shop.branchId, ownerId)).toBe("open_orders");
    await markHandedOver(app, shop.id, t.id);
    expect(await closeBranch(app, shop.id, shop.branchId, ownerId)).toBe("ok");
    expect((await listBranches(app, shop.id)).map((b) => b.id)).toEqual([shop.otherBranchId]);
    expect(await closeBranch(app, shop.id, shop.otherBranchId, ownerId)).toBe("last_branch");
    const blocked = await createTicket(app, shop.id, { branchId: shop.branchId, number: "2", customerName: null, note: null, externalRef: null }, "dashboard");
    expect(blocked).toEqual({ ok: false, reason: "branch_not_found" });
    expect(await reopenBranch(app, shop.id, shop.branchId, ownerId)).toBe(true);
    expect(await inShop<{ action: string }>("select action from audit_events where action like 'branch.%' order by id")).toEqual([{ action: "branch.closed" }, { action: "branch.reopened" }]);
  });
});

describe("team", () => {
  it("changes a role and branch but never an owner's, and records it", async () => {
    const email = `${randomUUID()}@example.com`;
    await addStaff(app, shop.id, { email, role: "cashier", branchId: shop.branchId }, ownerId);
    const member = (await listStaff(app, shop.id)).find((m) => m.email === email)!;
    expect(await updateStaff(app, shop.id, member.userId, { role: "branch_manager", branchId: shop.otherBranchId }, ownerId)).toEqual({ ok: true });
    expect(await updateStaff(app, shop.id, ownerId, { role: "cashier", branchId: shop.branchId }, ownerId)).toEqual({ ok: false, reason: "not_found" });
    const other = await newTestShop(app);
    expect(await updateStaff(app, shop.id, member.userId, { role: "cashier", branchId: other.branchId }, ownerId)).toEqual({ ok: false, reason: "branch_not_found" });
    expect(await inShop<{ details: object }>("select details from audit_events where action = 'staff.role_changed'")).toMatchObject([{ details: { email, from: "cashier", to: "branch_manager" } }]);
  });

  it("transfers ownership to a member only, and the shop is never without an owner", async () => {
    const outsider = await user(`${randomUUID()}@example.com`);
    expect(await transferOwnership(app, shop.id, outsider, ownerId, true)).toBe(false);
    expect((await listStaff(app, shop.id)).map((m) => m.role)).toEqual(["owner"]);
    const email = `${randomUUID()}@example.com`;
    await addStaff(app, shop.id, { email, role: "cashier", branchId: shop.branchId }, ownerId);
    const heir = (await listStaff(app, shop.id)).find((m) => m.email === email)!;
    expect(await transferOwnership(app, shop.id, ownerId, heir.userId, true)).toBe(false); // a cashier cannot take or give it
    expect(await transferOwnership(app, shop.id, heir.userId, ownerId, true)).toBe(true);
    expect((await listStaff(app, shop.id)).map((m) => [m.email, m.role])).toEqual([[email, "owner"]]);
  });
});

describe("menu editing", () => {
  it("adds groups with choices, edits them, and shows them on the public menu", async () => {
    const group = await createGroup(app, shop.id, shop.cookie, { nameAr: "التسخين", nameEn: "Heating", required: true, maxChoices: 1 });
    if (!group.ok) throw new Error();
    expect(await createGroup(app, shop.id, shop.cookie, { nameAr: "التسخين", nameEn: null, required: false, maxChoices: 1 })).toEqual({ ok: false, reason: "duplicate" });
    const choice = await addOption(app, shop.id, { itemId: shop.cookie, kind: "choice", groupId: group.id, nameAr: "مسخّن", nameEn: null, price: "0" });
    expect(choice.ok).toBe(true);
    // A choice cannot be filed under another item's group.
    expect(await addOption(app, shop.id, { itemId: shop.latte, kind: "choice", groupId: group.id, nameAr: "س", nameEn: null, price: "0" })).toEqual({ ok: false, reason: "not_found" });
    if (choice.ok) expect(await updateOption(app, shop.id, choice.id, { nameAr: "دافئ", nameEn: "Warm", price: "1.50" })).toEqual({ ok: true });
    await updateGroup(app, shop.id, group.id, { nameAr: "كيف تحبه؟", nameEn: null, required: false, maxChoices: 2 });
    const cookie = (await getPublicMenu(app, shop.slug))!.sections[0].items.find((i) => i.id === shop.cookie);
    expect(cookie?.groups).toMatchObject([{ nameAr: "كيف تحبه؟", required: false, maxChoices: 2, choices: [{ nameAr: "دافئ", nameEn: "Warm", price: "1.50" }] }]);
  });

  it("moves items one place at a time, even when they share a position", async () => {
    const ids = async () => (await getMenu(app, shop.id))[0].items.map((i) => i.id);
    await inShop("update menu_items set position = 0");
    const [first, second, third] = await ids();
    expect(await moveRow(app, shop.id, "item", third, "up")).toBe(true);
    expect(await ids()).toEqual([first, third, second]);
    expect(await moveRow(app, shop.id, "item", first, "down")).toBe(true);
    expect(await ids()).toEqual([third, first, second]);
    expect(await moveRow(app, shop.id, "item", third, "up")).toBe(false);
    const other = await newTestShop(app);
    expect(await moveRow(app, other.id, "item", second, "up")).toBe(false);
  });

  it("marks an item out in one branch until its next business day", async () => {
    expect(await setBranchSoldOut(app, shop.id, shop.branchId, shop.latte, true)).toBe(true);
    const out = async (branch: string) => (await listStock(app, shop.id, branch)).filter((i) => i.soldOut).map((i) => i.id);
    expect(await out(shop.branchId)).toEqual([shop.latte]);
    expect(await out(shop.otherBranchId)).toEqual([]);
    const [{ hours }] = await inShop<{ hours: number }>("select extract(epoch from until - now())::float8 / 3600 as hours from item_sold_out");
    expect(hours).toBeGreaterThan(0);
    expect(hours).toBeLessThanOrEqual(24);
    await setBranchSoldOut(app, shop.id, shop.branchId, shop.latte, false);
    expect(await out(shop.branchId)).toEqual([]);
    const other = await newTestShop(app);
    expect(await setBranchSoldOut(app, shop.id, shop.branchId, other.latte, true)).toBe(false);
  });

  it("adds a pasted list as drafts, into sections found by name or created", async () => {
    const row = (section: string, nameAr: string, price: string) => ({ section, nameAr, price, nameEn: null, descriptionAr: null, calories: null });
    expect(await addPastedItems(app, shop.id, [row("قهوة", "موكا", "19.00"), row("حلى", "كيك", "22.50"), row("قهوة", "كورتادو", "15")])).toEqual({ sections: 1, items: 3 });
    const menu = await getMenu(app, shop.id);
    expect(menu.map((s) => [s.nameAr, s.items.length])).toEqual([["قهوة", 5], ["حلى", 1]]);
    expect(menu[0].items.slice(-2).map((i) => [i.nameAr, i.price, i.status])).toEqual([["موكا", "19.00", "draft"], ["كورتادو", "15.00", "draft"]]);
  });
});

describe("points and messages to card holders", () => {
  it("earns points from the order's total once collected, and spends them once", async () => {
    await saveProgram(app, shop.id, { kind: "points", stampsRequired: 50, pointsPerRiyal: "1.5", reward: "مشروب مجاني", active: true });
    const card = await createCard(app, shop.slug, visitor);
    if (!card.ok) throw new Error(card.reason);
    for (const [number, total] of [["1", "17.50"], ["2", "22.00"], ["3", undefined]] as const) {
      const t = await ticket(number, total);
      expect(await linkTicketToCard(app, t.publicToken, card.token)).toMatchObject({ ok: true, linked: true });
      await markHandedOver(app, shop.id, t.id);
    }
    const view = (await getCardByToken(app, shop.slug, card.token))!;
    expect(view).toMatchObject({ stamps: 26 + 33, rewardsAvailable: 1, program: { kind: "points" } });
    const spent = await Promise.all([1, 2].map(() => redeemReward(app, shop.id, view.code, ownerId)));
    expect(spent.filter((r) => r.ok)).toEqual([{ ok: true, reward: "مشروب مجاني", stampsLeft: 9 }]);
    // Switching to stamps starts from zero: points are not turned into stamps.
    await saveProgram(app, shop.id, { stampsRequired: 5, reward: "قهوة", active: true });
    expect(await findCardByCode(app, shop.id, view.code)).toMatchObject({ stamps: 0, rewardsAvailable: 0 });
  });

  it("sends to devices that asked, once a day, and stops when switched off", async () => {
    await drain();
    await saveProgram(app, shop.id, { stampsRequired: 5, reward: "قهوة", active: true });
    expect(await sendCampaign(app, shop.id, ownerId, { title: "ن", body: "ر" })).toEqual({ ok: false, reason: "nobody" });
    const card = await createCard(app, shop.slug, visitor);
    if (!card.ok) throw new Error(card.reason);
    const [phone, tablet] = [device(), device()];
    expect(await subscribeCard(app, shop.slug, card.token, phone)).toBe("ok");
    expect(await subscribeCard(app, shop.slug, card.token, phone)).toBe("ok");
    expect(await subscribeCard(app, shop.slug, card.token, tablet)).toBe("ok");
    expect(await subscribeCard(app, shop.slug, "x".repeat(22), phone)).toBe("not_found");
    await unsubscribeCard(app, shop.slug, card.token, tablet.endpoint);
    expect(await sendCampaign(app, shop.id, ownerId, { title: "عرض الجمعة", body: "لاتيه بـ 10" })).toEqual({ ok: true, devices: 1 });
    expect(await sendCampaign(app, shop.id, ownerId, { title: "ثاني", body: "س" })).toEqual({ ok: false, reason: "too_soon" });
    const pusher = new Recorder();
    await processDueJobs(worker, pusher, 100);
    expect(pusher.sent).toMatchObject([{ title: "كوفي الاختبار: عرض الجمعة", body: "لاتيه بـ 10", url: `/c/${shop.slug}/${card.token}` }]);
    expect(await campaignStatus(app, shop.id)).toMatchObject({ subscribers: 1, canSend: false, recent: [{ recipients: 1, sent: 1 }] });
  });
});

describe("reports", () => {
  it("sums sales, order types and the most ordered items over chosen dates", async () => {
    const order = (over: object) =>
      placeOrder(app, shop.slug, placeOrderSchema.parse({ key: randomUUID(), branchId: shop.branchId, type: "pickup", lines: [], expectedTotal: 0, ...over }), visitor);
    await inShop("update branches set auto_accept = true");
    await order({ lines: [{ itemId: shop.cookie, sizeId: null, addonIds: [], quantity: 3 }], expectedTotal: 2700 });
    await order({ type: "table", tableCode: shop.tableCode, lines: [{ itemId: shop.latte, sizeId: null, addonIds: [shop.oat], quantity: 1 }], expectedTotal: 2000 });
    const all = await inShop<{ id: string }>("select id from tickets");
    for (const t of all) await markHandedOver(app, shop.id, t.id);
    await ticket("99", "10");
    const report = await getReport(app, shop.id);
    expect(report).toMatchObject({
      sales: { orders: 2, total: "47.00", average: "23.50", discounts: "0.00" },
      byType: { pickup: 2, table: 1, car: 0 },
      onlineOrders: 2,
      topItems: [{ name: "كوكيز", quantity: 3, revenue: "27.00" }, { name: "لاتيه", quantity: 1, revenue: "20.00" }],
    });
    expect(await getReport(app, shop.id, { range: { from: "2020-01-01", to: "2020-01-31" } })).toMatchObject({ days: 31, orders: 0, sales: { total: "0.00", average: null }, topItems: [] });
  });
});

describe("leaving", () => {
  it("hides the shop at once, can be undone, and erases everything after 30 days and not before", async () => {
    await updateShop(app, shop.id, ownerId, { name: "اسم جديد", kind: "bakery" });
    await setDeletionRequested(app, shop.id, ownerId, true);
    expect(await getPublicMenu(app, shop.slug)).toBeNull();
    await eraseLeavingShops(worker);
    await setDeletionRequested(app, shop.id, ownerId, false);
    expect((await getPublicMenu(app, shop.slug))?.name).toBe("اسم جديد");

    const t = await ticket("1", "5");
    await markHandedOver(app, shop.id, t.id);
    await callService(app, shop.slug, shop.tableCode, "bill", visitor);
    const other = await newTestShop(app);
    await inShop("update establishments set deletion_requested_at = now() - interval '31 days'");
    expect(await eraseLeavingShops(worker)).toBe(1);
    for (const table of ["establishments", "branches", "tickets", "menu_items", "dining_tables", "memberships", "audit_events", "service_calls"]) {
      const column = table === "establishments" ? "id" : "establishment_id";
      expect(await inShop(`select 1 from ${table} where ${column} = $1`, [shop.id])).toEqual([]);
    }
    expect(await getPublicMenu(app, other.slug)).not.toBeNull();
  });

  it("lets nobody but the worker erase, and resets only demo shops", async () => {
    await expect(app.query("select erase_leaving_shops()")).rejects.toMatchObject({ code: "42501" });
    await expect(app.query("select erase_shop_activity($1)", [shop.id])).rejects.toMatchObject({ code: "42501" });
    await ticket("1");
    await expect(app.query("select reset_demo_activity($1)", [shop.id])).rejects.toMatchObject({ code: "42501" });
    expect(await inShop("select 1 from tickets")).toHaveLength(1);
    await inShop("update establishments set is_demo = true");
    await app.query("select reset_demo_activity($1)", [shop.id]);
    expect(await inShop("select 1 from tickets")).toEqual([]);
    expect(await getMenu(app, shop.id)).toHaveLength(1);
  });
});

describe("platform administration", () => {
  const plan = { nameAr: "الأساسية", nameEn: "Basic", monthlyPrice: "100", yearlyPrice: "1000", maxBranches: 2, featuresAr: "منيو\nنداء", featuresEn: "", published: false };

  it("opens nothing to a user who is not an administrator, whatever the server asks for", async () => {
    expect(await isPlatformAdmin(app, ownerId)).toBe(false);
    expect(await listShops(app, ownerId)).toEqual([]);
    await expect(setSuspended(app, ownerId, shop.id, "x")).rejects.toMatchObject({ code: "42501" });
    await expect(savePlan(app, ownerId, null, plan)).rejects.toMatchObject({ code: "42501" });
    await expect(app.query("insert into platform_admins (user_id) values ($1)", [ownerId])).rejects.toMatchObject({ code: "42501" });
    await expect(withTenant(app, shop.id, (c) => c.query("insert into subscriptions (establishment_id, status) values ($1, 'active')", [shop.id]))).rejects.toMatchObject({ code: "42501" });
  });

  it("lists shops with counts, suspends, sets a plan with its branch limit, and keeps invoices settled", async () => {
    const admin = await user(`${randomUUID()}@example.com`);
    await owner.query("insert into platform_admins (user_id) values ($1)", [admin]);
    expect(await isPlatformAdmin(app, admin)).toBe(true);
    await ticket("1");
    const found = (await listShops(app, admin)).find((s) => s.id === shop.id);
    expect(found).toMatchObject({ kind: "cafe", branches: 2, orders30d: 1, planId: null, unpaid: "0" });

    expect(await setSuspended(app, admin, shop.id, "لم يُسدَّد الاشتراك")).toBe(true);
    expect(await getPublicMenu(app, shop.slug)).toBeNull();
    expect(await setSuspended(app, admin, shop.id, null)).toBe(true);
    expect(await getPublicMenu(app, shop.slug)).not.toBeNull();

    await savePlan(app, admin, null, plan);
    const saved = (await listPlans(app, admin)).find((p) => p.nameAr === "الأساسية")!;
    expect((await listPublishedPlans(app)).some((p) => p.id === saved.id)).toBe(false);
    await savePlan(app, admin, saved.id, { ...plan, published: true });
    expect((await listPublishedPlans(app)).some((p) => p.id === saved.id)).toBe(true);
    await saveSubscription(app, admin, shop.id, { planId: saved.id, status: "active", periodEndsOn: "2027-01-31" });
    expect(await addBranch(app, shop.id, { name: "ثالث", timezone: "Asia/Riyadh", dayStartsAt: "04:00" })).toEqual({ ok: false, reason: "too_many" });

    await addInvoice(app, admin, shop.id, { description: "اشتراك يناير", amount: "100", dueOn: null });
    const [invoice] = await shopInvoices(app, admin, shop.id);
    expect(await settleInvoice(app, admin, invoice.id, "paid")).toBe(true);
    expect(await settleInvoice(app, admin, invoice.id, "void")).toBe(false);
    await archivePlan(app, admin, saved.id);
    expect(await ownSubscription(app, shop.id)).toMatchObject({ plan: { nameAr: "الأساسية" }, status: "active", periodEndsOn: "2027-01-31", invoices: [{ amount: "100.00" }] });
    const other = await newTestShop(app);
    expect(await ownSubscription(app, other.id)).toBeNull();
  });
});
