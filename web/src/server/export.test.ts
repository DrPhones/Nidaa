import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createApiKey } from "./api-keys";
import { withTenant } from "./db/tenant";
import { exportEstablishment } from "./export";
import { linkTicketToCard, saveProgram } from "./loyalty";
import { createItem, createSection, itemInputSchema } from "./menu";
import { createScreen, createTicket, ticketInputSchema } from "./tickets";

let app: Pool;

async function shop(name: string) {
  const id = randomUUID();
  const branchId = await withTenant(app, id, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, $2, $3)", [id, name, `ex-${id.slice(0, 8)}`]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'رئيسي') returning id", [id]);
    return b.rows[0].id;
  });
  return { id, branchId };
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 3 });
});

afterAll(async () => {
  await app.end();
});

describe("establishment export", () => {
  it("contains the shop's own data and none of its secrets", async () => {
    const a = await shop("متجر أ");
    const b = await shop("متجر ب");

    const sectionId = await createSection(app, a.id, { nameAr: "قهوة", nameEn: null });
    await createItem(app, a.id, itemInputSchema.parse({ sectionId, nameAr: "لاتيه", price: "14.50" }));
    const ticket = await createTicket(app, a.id, ticketInputSchema.parse({ branchId: a.branchId, number: "7", customerName: "سارة" }), "dashboard");
    if (!ticket.ok) throw new Error("setup");
    await saveProgram(app, a.id, { stampsRequired: 5, reward: "قهوة مجاناً", active: true });
    const card = await linkTicketToCard(app, ticket.ticket.publicToken, null);
    if (!card.ok) throw new Error("setup");
    const screen = await createScreen(app, a.id, { branchId: a.branchId, kind: "kitchen", name: "المطبخ" });
    if (!screen.ok) throw new Error("setup");
    const key = await createApiKey(app, a.id, { name: "الكاشير", branchId: null, isTest: false });
    if (!key.ok) throw new Error("setup");
    await createTicket(app, b.id, ticketInputSchema.parse({ branchId: b.branchId, number: "9", customerName: "سر متجر ب" }), "dashboard");

    await withTenant(app, a.id, (c) =>
      c.query(
        `update branches set maps_url = 'https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9', latitude = 24.7112233, longitude = 46.6744556,
                street = 'شارع العليا', city = 'الرياض' where id = $1`,
        [a.branchId],
      ),
    );

    const data = await exportEstablishment(app, a.id);
    expect(data.establishment).toMatchObject({ id: a.id, name: "متجر أ", has_logo: false });
    expect(data.branches).toEqual([
      expect.objectContaining({
        id: a.branchId,
        name: "رئيسي",
        maps_url: "https://maps.app.goo.gl/AbCdEfGhIjKlMnOp9",
        latitude: "24.711223",
        longitude: "46.674456",
        street: "شارع العليا",
        district: null,
        city: "الرياض",
      }),
    ]);
    expect(data.menu_items).toEqual([expect.objectContaining({ name_ar: "لاتيه", price: "14.50" })]);
    expect(data.tickets).toEqual([expect.objectContaining({ number: "7", customer_name: "سارة" })]);
    expect(data.loyalty_cards).toEqual([expect.objectContaining({ code: card.card.code })]);
    expect(data.api_keys).toEqual([expect.objectContaining({ name: "الكاشير", prefix: key.apiKey.prefix })]);
    expect(data.truncated).toEqual([]);

    const json = JSON.stringify(data);
    for (const secret of [ticket.ticket.publicToken, card.card.token, screen.token, key.key]) {
      expect(json).not.toContain(secret);
    }
    for (const column of ["public_token", "token_hash", "key_hash", '"token"']) {
      expect(json).not.toContain(column);
    }
    expect(json).not.toContain("سر متجر ب");
  });
});
