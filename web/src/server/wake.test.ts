import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";

// On Node the wake is a no-op, so it is mocked here to check that committed
// work (a ready order's rings) wakes the Cloudflare job runner, and only after
// the commit.
const wake = vi.hoisted(() => vi.fn());
vi.mock("./platform", () => ({ wakeBackgroundWork: wake, onWorkers: () => false }));

const { withTenant } = await import("./db/tenant");
const { createTicket, insertTicket, markReady } = await import("./tickets");

let app: Pool;

async function newShop() {
  const establishmentId = randomUUID();
  const branchId = await withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'Wake', $2)", [
      establishmentId,
      `wake-${establishmentId.slice(0, 8)}`,
    ]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, '1') returning id", [
      establishmentId,
    ]);
    return b.rows[0].id;
  });
  return { establishmentId, branchId };
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 2 });
});
afterAll(async () => {
  await app.end();
});
beforeEach(() => wake.mockClear());

describe("waking the background job runner", () => {
  it("wakes it once, after the commit that queues a ready order's rings", async () => {
    const shop = await newShop();
    const created = await createTicket(app, shop.establishmentId, { branchId: shop.branchId, number: "1", customerName: null, note: null, externalRef: null }, "dashboard");
    if (!created.ok) throw new Error("ticket not created");
    expect(wake).not.toHaveBeenCalled();
    await markReady(app, shop.establishmentId, created.ticket.id);
    expect(wake).toHaveBeenCalledTimes(1);
    // Ready again: nothing new is queued, so no wake.
    await markReady(app, shop.establishmentId, created.ticket.id);
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it("does not wake it for a test order, which never rings", async () => {
    const shop = await newShop();
    const created = await withTenant(app, shop.establishmentId, (c) =>
      insertTicket(c, shop.establishmentId, { branchId: shop.branchId, number: "2", customerName: null, note: null, externalRef: null }, "api", true),
    );
    if (!created.ok) throw new Error("ticket not created");
    await markReady(app, shop.establishmentId, created.ticket.id);
    expect(wake).not.toHaveBeenCalled();
  });
});
