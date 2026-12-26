import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import { createItem, createSection, itemInputSchema, setItemPublished } from "./menu";
import { getSetupProgress } from "./setup-progress";
import { createScreen, createTicket, revokeScreen, listScreens, ticketInputSchema } from "./tickets";

let app: Pool;

async function newShop() {
  const establishmentId = randomUUID();
  const branchId = await withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مقهى', $2)", [
      establishmentId,
      `sp-${establishmentId.slice(0, 8)}`,
    ]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'الفرع') returning id", [
      establishmentId,
    ]);
    return b.rows[0].id;
  });
  return { establishmentId, branchId };
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 4 });
});

afterAll(async () => {
  await app.end();
});

describe("setup progress", () => {
  it("follows the establishment's own data, step by step", async () => {
    const shop = await newShop();
    const other = await newShop();
    const none = { hasItems: false, hasPublishedItem: false, hasTicket: false, hasScreen: false, takesOrders: false };
    expect(await getSetupProgress(app, shop.establishmentId)).toEqual(none);

    const sectionId = await createSection(app, shop.establishmentId, { nameAr: "قهوة", nameEn: null });
    const item = await createItem(app, shop.establishmentId, itemInputSchema.parse({ sectionId, nameAr: "لاتيه", price: "14" }));
    if (!item.ok) throw new Error("setup");
    expect(await getSetupProgress(app, shop.establishmentId)).toMatchObject({ hasItems: true, hasPublishedItem: false });

    await setItemPublished(app, shop.establishmentId, item.id, true);
    expect(await getSetupProgress(app, shop.establishmentId)).toMatchObject({ hasPublishedItem: true });

    // A POS test order is not the first real order.
    const test = await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: shop.branchId, number: "9" }), "dashboard");
    if (!test.ok) throw new Error("setup");
    await withTenant(app, shop.establishmentId, (c) => c.query("update tickets set is_test = true where id = $1", [test.ticket.id]));
    expect(await getSetupProgress(app, shop.establishmentId)).toMatchObject({ hasTicket: false });
    await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: shop.branchId, number: "10" }), "dashboard");
    expect(await getSetupProgress(app, shop.establishmentId)).toMatchObject({ hasTicket: true });

    const screen = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "waiting", name: "الصالة" });
    if (!screen.ok) throw new Error("setup");
    expect(await getSetupProgress(app, shop.establishmentId)).toEqual({
      hasItems: true,
      hasPublishedItem: true,
      hasTicket: true,
      hasScreen: true,
      takesOrders: false,
    });
    const [s] = await listScreens(app, shop.establishmentId);
    await revokeScreen(app, shop.establishmentId, s.id);
    expect(await getSetupProgress(app, shop.establishmentId)).toMatchObject({ hasScreen: false });

    // Another establishment's data never counts.
    expect(await getSetupProgress(app, other.establishmentId)).toEqual(none);
  });
});
