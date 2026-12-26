import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSession, resolveSession } from "./auth/sessions";
import { withTenant } from "./db/tenant";
import { createTicket, ticketInputSchema } from "./tickets";
import {
  addBranch,
  addStaff,
  branchInputSchema,
  listBranchDetails,
  listStaff,
  removeStaff,
  staffInputSchema,
  updateBranch,
} from "./staff";

let app: Pool;

type Shop = { establishmentId: string; branchId: string; ownerId: string };

async function newShop(): Promise<Shop> {
  const establishmentId = randomUUID();
  const { rows } = await app.query<{ id: string }>("select auth_upsert_user($1) as id", [`owner-${establishmentId}@example.com`]);
  const ownerId = rows[0].id;
  return withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مطعم', $2)", [
      establishmentId,
      `st-${establishmentId.slice(0, 8)}`,
    ]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'الرئيسي') returning id", [
      establishmentId,
    ]);
    await c.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [establishmentId, ownerId]);
    return { establishmentId, branchId: b.rows[0].id, ownerId };
  });
}

const staff = (email: string, branchId: string, role = "cashier") => staffInputSchema.parse({ email, role, branchId });

async function userId(email: string) {
  const { rows } = await app.query<{ id: string }>("select auth_upsert_user($1) as id", [email]);
  return rows[0].id;
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 4 });
});

afterAll(async () => {
  await app.end();
});

describe("staff", () => {
  it("gives a cashier access to one branch, and takes it away at once", async () => {
    const shop = await newShop();
    const email = `Cashier-${randomUUID()}@Example.com`;
    expect(await addStaff(app, shop.establishmentId, staff(email, shop.branchId), shop.ownerId)).toEqual({ ok: true });
    expect(await addStaff(app, shop.establishmentId, staff(email, shop.branchId), shop.ownerId)).toEqual({ ok: false, reason: "already_member" });

    const listed = await listStaff(app, shop.establishmentId);
    expect(listed.map((m) => m.role)).toEqual(["owner", "cashier"]);
    expect(listed[1]).toMatchObject({ email: email.toLowerCase(), branchId: shop.branchId });

    const cashierId = await userId(email.toLowerCase());
    const session = await createSession(app, cashierId);
    expect((await resolveSession(app, session.token))?.active).toMatchObject({
      establishmentId: shop.establishmentId,
      role: "cashier",
      branchId: shop.branchId,
    });

    expect(await removeStaff(app, shop.establishmentId, cashierId, shop.ownerId)).toBe(true);
    expect((await resolveSession(app, session.token))?.active).toBeNull();
  });

  it("never removes an owner or the person removing, and stays within the establishment", async () => {
    const shop = await newShop();
    const other = await newShop();
    const email = `m-${randomUUID()}@example.com`;
    await addStaff(app, shop.establishmentId, staff(email, shop.branchId, "branch_manager"), shop.ownerId);
    const managerId = await userId(email);

    expect(await removeStaff(app, shop.establishmentId, shop.ownerId, managerId)).toBe(false);
    expect(await removeStaff(app, shop.establishmentId, managerId, managerId)).toBe(false);
    expect(await removeStaff(app, other.establishmentId, managerId, other.ownerId)).toBe(false);
    expect((await listStaff(app, shop.establishmentId)).length).toBe(2);
    expect(await addStaff(app, other.establishmentId, staff(`x-${randomUUID()}@example.com`, shop.branchId), other.ownerId)).toEqual({
      ok: false,
      reason: "branch_not_found",
    });
    expect((await listStaff(app, other.establishmentId)).map((m) => m.email)).not.toContain(email);
  });

  it("accepts only a valid email, a staff role and a branch", () => {
    for (const bad of [
      { email: "not-an-email", role: "cashier", branchId: randomUUID() },
      { email: "a@example.com", role: "owner", branchId: randomUUID() },
      { email: "a@example.com", role: "cashier", branchId: "x" },
    ]) {
      expect(staffInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("branches", () => {
  it("adds and edits branches with a real timezone and day start", async () => {
    const shop = await newShop();
    const input = (name: string, timezone = "Asia/Riyadh", dayStartsAt = "04:00") =>
      branchInputSchema.parse({ name, timezone, dayStartsAt });
    expect(await addBranch(app, shop.establishmentId, input("مكة", "Mars/Olympus"))).toEqual({ ok: false, reason: "bad_timezone" });
    expect(branchInputSchema.safeParse({ name: "x", timezone: "Asia/Riyadh", dayStartsAt: "25:00" }).success).toBe(false);

    const added = await addBranch(app, shop.establishmentId, input("جدة", "Asia/Riyadh", "05:30"));
    if (!added.ok) throw new Error(added.reason);
    expect(await updateBranch(app, shop.establishmentId, added.id, input("جدة - التحلية", "Asia/Dubai", "06:00"))).toEqual({
      ok: true,
      id: added.id,
    });
    const branches = await listBranchDetails(app, shop.establishmentId);
    expect(branches.find((b) => b.id === added.id)).toEqual({
      id: added.id,
      name: "جدة - التحلية",
      timezone: "Asia/Dubai",
      dayStartsAt: "06:00",
      closed: false,
    });
    // A ticket in the new branch uses its settings.
    const t = await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: added.id, number: "1" }), "dashboard");
    expect(t.ok).toBe(true);

    const other = await newShop();
    expect(await updateBranch(app, other.establishmentId, added.id, input("سرقة"))).toEqual({ ok: false, reason: "not_found" });
  });

  it("refuses a second branch with the same name, ignoring case and extra spaces", async () => {
    const shop = await newShop();
    const input = (name: string) => branchInputSchema.parse({ name, timezone: "Asia/Riyadh", dayStartsAt: "04:00" });

    const olaya = await addBranch(app, shop.establishmentId, input("فرع العليا"));
    if (!olaya.ok) throw new Error(olaya.reason);
    expect(await addBranch(app, shop.establishmentId, input("  فرع   العليا "))).toEqual({ ok: false, reason: "duplicate_name" });
    expect(await addBranch(app, shop.establishmentId, input("الرئيسي"))).toEqual({ ok: false, reason: "duplicate_name" });
    const mall = await addBranch(app, shop.establishmentId, input("Riyadh Park"));
    if (!mall.ok) throw new Error(mall.reason);
    expect(await addBranch(app, shop.establishmentId, input("riyadh  PARK"))).toEqual({ ok: false, reason: "duplicate_name" });

    // Renaming onto another branch's name is refused; saving a branch under its own name is fine.
    expect(await updateBranch(app, shop.establishmentId, mall.id, input("فرع العليا"))).toEqual({ ok: false, reason: "duplicate_name" });
    expect(await updateBranch(app, shop.establishmentId, olaya.id, input("فرع العليا"))).toEqual({ ok: true, id: olaya.id });

    // Two adds with the same name at the same time: one wins.
    const both = await Promise.all([
      addBranch(app, shop.establishmentId, input("النرجس")),
      addBranch(app, shop.establishmentId, input("النرجس")),
    ]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);

    // Another establishment may use the same name.
    const other = await newShop();
    expect((await addBranch(app, other.establishmentId, input("فرع العليا"))).ok).toBe(true);
  });
});
