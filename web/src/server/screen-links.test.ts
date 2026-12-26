import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import { newScreenLink } from "./screen-links";
import { createScreen, getScreenView, listScreens, revokeScreen } from "./tickets";

let app: Pool;

async function newShop() {
  const establishmentId = randomUUID();
  const branchId = await withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مقهى', $2)", [
      establishmentId,
      `sl-${establishmentId.slice(0, 8)}`,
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

describe("new screen link", () => {
  it("replaces the link: the new one opens the same screen and the old one stops working", async () => {
    const shop = await newShop();
    const created = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "kitchen", name: "المطبخ" });
    if (!created.ok) throw new Error("setup");
    const [screen] = await listScreens(app, shop.establishmentId);

    const renewed = await newScreenLink(app, shop.establishmentId, screen.id);
    if (!renewed.ok) throw new Error("expected a new link");
    expect(renewed.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(renewed.token).not.toBe(created.token);

    expect(await getScreenView(app, created.token)).toBeNull();
    expect(await getScreenView(app, renewed.token)).toMatchObject({ kind: "kitchen", name: "المطبخ" });
    // Still one screen, same row.
    expect((await listScreens(app, shop.establishmentId)).map((s) => s.id)).toEqual([screen.id]);
  });

  it("does not touch another establishment's screen", async () => {
    const a = await newShop();
    const b = await newShop();
    const created = await createScreen(app, b.establishmentId, { branchId: b.branchId, kind: "waiting", name: "الصالة" });
    if (!created.ok) throw new Error("setup");
    const [screen] = await listScreens(app, b.establishmentId);

    expect(await newScreenLink(app, a.establishmentId, screen.id)).toEqual({ ok: false, reason: "not_found" });
    expect(await getScreenView(app, created.token)).toMatchObject({ kind: "waiting" });
  });

  it("does not bring back a revoked screen", async () => {
    const shop = await newShop();
    const created = await createScreen(app, shop.establishmentId, { branchId: shop.branchId, kind: "counter", name: "الكاشير" });
    if (!created.ok) throw new Error("setup");
    const [screen] = await listScreens(app, shop.establishmentId);
    await revokeScreen(app, shop.establishmentId, screen.id);

    expect(await newScreenLink(app, shop.establishmentId, screen.id)).toEqual({ ok: false, reason: "not_found" });
  });
});
