import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Pool } from "pg";
import { withDbContext } from "../db/tenant";
import { getMenu } from "../menu";
import { getReport } from "../reports";
import { getScreenView, listTodayTickets } from "../tickets";
import { listTables } from "../tables";
import { DEMO_SHOPS, type DemoKey } from "./data";
import { demoId, demoLinks, demoUser, resetDemo, resetDemosDaily } from "./seed";

let app: Pool;
beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 6 });
});
afterAll(() => app.end());

describe.each(Object.keys(DEMO_SHOPS) as DemoKey[])("the %s demo", (key) => {
  const shop = DEMO_SHOPS[key];
  const id = demoId(shop.slug, "shop");
  const main = demoId(shop.slug, "branch:main");

  it("is built whole, with a month of orders and orders being prepared now", async () => {
    expect(await resetDemo(app, key)).toBe(true);
    const menu = await getMenu(app, id);
    expect(menu.map((s) => s.items.length)).toEqual(shop.sections.map((s) => s.items.length));
    expect(menu.flatMap((s) => s.items).every((i) => i.status === "published")).toBe(true);
    expect(await listTables(app, id, main)).toHaveLength(shop.branches[0].tables.length);
    const today = await listTodayTickets(app, id, main);
    expect(today.filter((t) => t.status === "placed")).toHaveLength(2);
    expect(today.filter((t) => t.status === "waiting")).toHaveLength(4);
    const report = await getReport(app, id, { range: { days: 30 } });
    expect(report.orders).toBeGreaterThan(400);
    expect(Number(report.sales.total)).toBeGreaterThan(5000);
    expect(report.topItems.length).toBe(10);
    const kitchen = await getScreenView(app, demoLinks(key).kitchen.slice("/s/".length));
    expect(kitchen?.tickets.length).toBeGreaterThan(3);
  });

  it("comes back to the same start after a visitor changed it", async () => {
    await withDbContext(app, { establishmentId: id }, async (client) => {
      await client.query("update menu_items set name_ar = 'عبث', price = 1 where establishment_id = $1", [id]);
      await client.query("insert into menu_sections (establishment_id, name_ar) values ($1, 'قسم زائر')", [id]);
      await client.query("update dining_tables set label = 'x' where id = $1", [demoId(shop.slug, "table:main:1")]);
      await client.query("update dining_tables set label = '1' where id = $1", [demoId(shop.slug, "table:main:2")]);
      await client.query("update screens set revoked_at = now() where establishment_id = $1", [id]);
    });
    await resetDemo(app, key);
    const menu = await getMenu(app, id);
    expect(menu.map((s) => s.nameAr)).toEqual(shop.sections.map((s) => s.ar));
    expect(menu[0].items[0]).toMatchObject({ nameAr: shop.sections[0].items[0].ar, price: shop.sections[0].items[0].price });
    expect((await listTables(app, id, main)).map((t) => t.label)).toEqual(expect.arrayContaining(shop.branches[0].tables));
    expect(await getScreenView(app, demoLinks(key).waiting.slice("/s/".length))).not.toBeNull();
  });

  it("is not pulled away from somebody who is showing it", async () => {
    expect(await resetDemo(app, key, { onlyIfStale: true })).toBe(false);
  });

  it("goes back to its start once a day", async () => {
    expect(await resetDemosDaily(app)).toBe(0);
    await withDbContext(app, { establishmentId: id }, async (client) => {
      await client.query("update establishments set demo_reset_at = now() - interval '25 hours' where id = $1", [id]);
      await client.query("select reset_demo_activity($1)", [id]);
    });
    expect(await resetDemosDaily(app)).toBe(1);
  });

  it("lets a visitor in as its owner or cashier only", async () => {
    expect((await demoUser(app, key, "owner"))?.establishmentId).toBe(id);
    expect((await demoUser(app, key, "cashier"))?.userId).not.toBe((await demoUser(app, key, "owner"))?.userId);
  });
});
