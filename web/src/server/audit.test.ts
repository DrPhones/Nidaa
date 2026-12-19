import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { listAuditEvents } from "./audit";
import { withDbContext, withTenant } from "./db/tenant";
import { createItem, createSection, itemInputSchema, updateItem } from "./menu";
import { addStaff, removeStaff, staffInputSchema } from "./staff";

let app: Pool;

async function newShop() {
  const establishmentId = randomUUID();
  const { rows } = await app.query<{ id: string }>("select auth_upsert_user($1) as id", [`aud-${establishmentId}@example.com`]);
  const ownerId = rows[0].id;
  const branchId = await withDbContext(app, { establishmentId, userId: ownerId }, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'سجل', $2)", [establishmentId, `au-${establishmentId.slice(0, 8)}`]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'رئيسي') returning id", [establishmentId]);
    await c.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [establishmentId, ownerId]);
    return b.rows[0].id;
  });
  return { establishmentId, ownerId, branchId };
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
});

afterAll(async () => {
  await app.end();
});

describe("audit log", () => {
  it("records adding and removing staff and price changes, with who did it", async () => {
    const shop = await newShop();
    const email = `cashier-${randomUUID()}@example.com`;
    const input = staffInputSchema.parse({ email, role: "cashier", branchId: shop.branchId });
    expect(await addStaff(app, shop.establishmentId, input, shop.ownerId)).toEqual({ ok: true });
    const { rows } = await app.query<{ id: string }>("select auth_upsert_user($1) as id", [email]);
    expect(await removeStaff(app, shop.establishmentId, rows[0].id, shop.ownerId)).toBe(true);

    const sectionId = await createSection(app, shop.establishmentId, { nameAr: "قسم", nameEn: null });
    const item = await createItem(app, shop.establishmentId, itemInputSchema.parse({ sectionId, nameAr: "شاي", price: "5" }));
    if (!item.ok) throw new Error("setup");
    const save = (price: string) =>
      updateItem(app, shop.establishmentId, item.id, itemInputSchema.parse({ sectionId, nameAr: "شاي", price }), shop.ownerId);
    await save("5.00"); // same price: nothing to record
    await save("6.50");

    const events = await listAuditEvents(app, shop.establishmentId);
    const ownerEmail = `aud-${shop.establishmentId}@example.com`;
    expect(events.map((e) => [e.action, e.actorEmail, e.details])).toEqual([
      ["item.price_changed", ownerEmail, { name: "شاي", from: "5.00", to: "6.50" }],
      ["staff.removed", ownerEmail, { email, role: "cashier", branch_id: shop.branchId }],
      ["staff.added", ownerEmail, { email, role: "cashier", branch_id: shop.branchId }],
      ["staff.added", ownerEmail, { email: ownerEmail, role: "owner", branch_id: null }],
    ]);
  });

  it("cannot be changed or deleted by the app, and each shop sees only its own", async () => {
    const a = await newShop();
    const b = await newShop();
    await withTenant(app, a.establishmentId, async (c) => {
      await expect(c.query("update audit_events set action = 'staff.added'")).rejects.toMatchObject({ code: "42501" });
    });
    await withTenant(app, a.establishmentId, async (c) => {
      await expect(c.query("delete from audit_events")).rejects.toMatchObject({ code: "42501" });
    });
    // Writing a row for another shop is refused by row level security.
    await withTenant(app, a.establishmentId, async (c) => {
      await expect(
        c.query("insert into audit_events (establishment_id, action) values ($1, 'staff.added')", [b.establishmentId]),
      ).rejects.toMatchObject({ code: "42501" });
    });
    const seenByA = await listAuditEvents(app, a.establishmentId);
    expect(seenByA.every((e) => e.details.email !== `aud-${b.establishmentId}@example.com`)).toBe(true);
    expect(seenByA).toHaveLength(1);
  });
});
