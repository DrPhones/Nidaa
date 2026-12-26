import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { afterCommit, withTenant } from "./tenant";

type Tenant = { id: string; branchId: string; sectionId: string; itemId: string; userId: string };

let app: Pool;
let owner: Client;
let a: Tenant;
let b: Tenant;

async function pgErrorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

// Creates one establishment with a branch, a section, an item and an owner,
// going through the same path the app uses (app role + withTenant). Users are
// global and created by the owner role, as the auth slice will do.
async function seedTenant(slug: string): Promise<Tenant> {
  const id = randomUUID();
  const userId = randomUUID();
  await owner.query("insert into app_users (id, email) values ($1, $2)", [userId, `${slug}@example.com`]);
  return withTenant(app, id, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, $2, $3)", [id, `Shop ${slug}`, slug]);
    const branch = await c.query<{ id: string }>(
      "insert into branches (establishment_id, name) values ($1, 'Main') returning id",
      [id],
    );
    await c.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [id, userId]);
    const section = await c.query<{ id: string }>(
      "insert into menu_sections (establishment_id, name_ar) values ($1, 'رئيسي') returning id",
      [id],
    );
    const item = await c.query<{ id: string }>(
      "insert into menu_items (establishment_id, section_id, name_ar, price) values ($1, $2, 'برياني', 25.50) returning id",
      [id, section.rows[0].id],
    );
    return { id, branchId: branch.rows[0].id, sectionId: section.rows[0].id, itemId: item.rows[0].id, userId };
  });
}

beforeAll(async () => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 1 });
  owner = new Client({ connectionString: inject("ownerDatabaseUrl") });
  await owner.connect();
  a = await seedTenant("tenant-a");
  b = await seedTenant("tenant-b");
});

afterAll(async () => {
  await app.end();
  await owner.end();
});

describe("runtime role", () => {
  it("is not a superuser and cannot bypass row level security", async () => {
    const { rows } = await app.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "select rolsuper, rolbypassrls from pg_roles where rolname = current_user",
    );
    expect(rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("cannot change the schema", async () => {
    expect(await pgErrorCode(app.query("create table sneaky (id int)"))).toBe("42501");
    expect(await pgErrorCode(app.query("drop table menu_items"))).toBe("42501");
  });

  it("cannot create or edit users directly", async () => {
    expect(await pgErrorCode(app.query("insert into app_users (email) values ('x@example.com')"))).toBe("42501");
    expect(
      await pgErrorCode(withTenant(app, a.id, (c) => c.query("update app_users set email = 'evil@example.com'"))),
    ).toBe("42501");
  });
});

describe("tenant isolation", () => {
  it("shows a tenant only its own rows", async () => {
    const seen = await withTenant(app, a.id, async (c) => ({
      establishments: (await c.query<{ id: string }>("select id from establishments")).rows.map((r) => r.id),
      branches: (await c.query<{ id: string }>("select id from branches")).rows.map((r) => r.id),
      items: (await c.query<{ id: string }>("select id from menu_items")).rows.map((r) => r.id),
      users: (await c.query<{ id: string }>("select id from app_users")).rows.map((r) => r.id),
    }));
    expect(seen).toEqual({ establishments: [a.id], branches: [a.branchId], items: [a.itemId], users: [a.userId] });
  });

  it("shows nothing without a tenant context", async () => {
    const { rows } = await app.query<{ n: number }>("select count(*)::int as n from menu_items");
    expect(rows[0].n).toBe(0);
  });

  it("applies to the owner role too (FORCE row level security)", async () => {
    const { rows } = await owner.query<{ n: number }>("select count(*)::int as n from menu_items");
    expect(rows[0].n).toBe(0);
  });

  it("refuses to write a row for another tenant", async () => {
    const code = await pgErrorCode(
      withTenant(app, a.id, (c) => c.query("insert into branches (establishment_id, name) values ($1, 'X')", [b.id])),
    );
    expect(code).toBe("42501");
  });

  it("refuses to move a row to another tenant", async () => {
    const code = await pgErrorCode(
      withTenant(app, a.id, (c) => c.query("update menu_items set establishment_id = $1 where id = $2", [b.id, a.itemId])),
    );
    expect(code).toBe("42501");
  });

  it("cannot see or change another tenant's rows by id", async () => {
    const result = await withTenant(app, a.id, (c) =>
      c.query("update menu_items set price = 0 where id = $1", [b.itemId]),
    );
    expect(result.rowCount).toBe(0);
    const price = await withTenant(app, b.id, (c) =>
      c.query<{ price: string }>("select price from menu_items where id = $1", [b.itemId]),
    );
    expect(price.rows[0].price).toBe("25.50");
  });

  it("refuses an item that points at another tenant's section", async () => {
    const code = await pgErrorCode(
      withTenant(app, a.id, (c) =>
        c.query("insert into menu_items (establishment_id, section_id, name_ar, price) values ($1, $2, 'x', 1)", [
          a.id,
          b.sectionId,
        ]),
      ),
    );
    expect(code).toBe("23503");
  });

  it("does not leak the tenant to the next use of a pooled connection", async () => {
    await withTenant(app, a.id, (c) => c.query("select 1"));
    // The pool has one connection, so this query reuses it.
    const { rows } = await app.query<{ tenant: string | null }>("select app_current_establishment() as tenant");
    expect(rows[0].tenant).toBeNull();
  });

  it("rolls back everything when the work fails", async () => {
    const failure = withTenant(app, a.id, async (c) => {
      await c.query("insert into branches (establishment_id, name) values ($1, 'Rolled back')", [a.id]);
      throw new Error("boom");
    });
    await expect(failure).rejects.toThrow("boom");
    const { rows } = await withTenant(app, a.id, (c) =>
      c.query("select 1 from branches where name = 'Rolled back'"),
    );
    expect(rows).toHaveLength(0);
  });

  it("rejects a tenant id that is not a UUID", async () => {
    await expect(withTenant(app, "1 or 1=1", (c) => c.query("select 1"))).rejects.toThrow();
  });
});

describe("constraints", () => {
  it("rejects a negative price", async () => {
    const code = await pgErrorCode(
      withTenant(app, a.id, (c) => c.query("update menu_items set price = -1 where id = $1", [a.itemId])),
    );
    expect(code).toBe("23514");
  });

  it("requires owners to span the establishment and staff to belong to a branch", async () => {
    const ownerWithBranch = await pgErrorCode(
      withTenant(app, a.id, (c) =>
        c.query("update memberships set branch_id = $1 where user_id = $2", [a.branchId, a.userId]),
      ),
    );
    expect(ownerWithBranch).toBe("23514");

    const cashierId = randomUUID();
    await owner.query("insert into app_users (id, email) values ($1, 'cashier-a@example.com')", [cashierId]);
    const cashierWithoutBranch = await pgErrorCode(
      withTenant(app, a.id, (c) =>
        c.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'cashier')", [a.id, cashierId]),
      ),
    );
    expect(cashierWithoutBranch).toBe("23514");
  });

  it("refuses a branch from another tenant on a membership", async () => {
    const userId = randomUUID();
    await owner.query("insert into app_users (id, email) values ($1, 'manager-a@example.com')", [userId]);
    const code = await pgErrorCode(
      withTenant(app, a.id, (c) =>
        c.query(
          "insert into memberships (establishment_id, user_id, role, branch_id) values ($1, $2, 'branch_manager', $3)",
          [a.id, userId, b.branchId],
        ),
      ),
    );
    expect(code).toBe("23503");
  });

  it("keeps establishment slugs unique", async () => {
    const id = randomUUID();
    const code = await pgErrorCode(
      withTenant(app, id, (c) =>
        c.query("insert into establishments (id, name, slug) values ($1, 'Copy', 'tenant-a')", [id]),
      ),
    );
    expect(code).toBe("23505");
  });
});

describe("afterCommit", () => {
  it("runs each action once, after the transaction commits", async () => {
    const log: string[] = [];
    const action = () => log.push("after");
    await withTenant(app, a.id, async (c) => {
      afterCommit(c, action);
      afterCommit(c, action);
      await c.query("select 1");
      log.push("work");
    });
    expect(log).toEqual(["work", "after"]);
  });

  it("does not run actions when the transaction rolls back", async () => {
    const log: string[] = [];
    await expect(
      withTenant(app, a.id, async (c) => {
        afterCommit(c, () => log.push("after"));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(log).toEqual([]);
  });

  it("keeps a committed transaction successful when an action fails", async () => {
    const result = await withTenant(app, a.id, async (c) => {
      afterCommit(c, () => {
        throw new Error("wake failed");
      });
      return "committed";
    });
    expect(result).toBe("committed");
  });

  it("refuses a connection that is not inside withDbContext", async () => {
    const c = await app.connect();
    try {
      expect(() => afterCommit(c, () => {})).toThrow(/inside withDbContext/);
    } finally {
      c.release();
    }
  });
});
