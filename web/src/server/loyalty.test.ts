import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import {
  deleteCard,
  findCardByCode,
  getCardByToken,
  linkTicketToCard,
  loyaltyStats,
  programSchema,
  redeemReward,
  saveProgram,
} from "./loyalty";
import { cancelTicket, createTicket, markHandedOver, markReady, ticketInputSchema } from "./tickets";

let app: Pool;
let worker: Pool;

type Shop = { establishmentId: string; branchId: string; slug: string; userId: string };

async function newShop(withProgram = true): Promise<Shop> {
  const establishmentId = randomUUID();
  const slug = `ly-${establishmentId.slice(0, 8)}`;
  const shop = await withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مقهى الولاء', $2)", [establishmentId, slug]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'فرع') returning id", [
      establishmentId,
    ]);
    return { establishmentId, branchId: b.rows[0].id, slug };
  });
  const { rows } = await app.query<{ id: string }>("select auth_upsert_user($1) as id", [`${establishmentId}@example.com`]);
  if (withProgram) await saveProgram(app, establishmentId, { stampsRequired: 3, reward: "قهوة مجاناً", active: true });
  return { ...shop, userId: rows[0].id };
}

let n = 0;
async function order(shop: Shop) {
  n++;
  const r = await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: shop.branchId, number: `L${n}` }), "dashboard");
  if (!r.ok) throw new Error(r.reason);
  return r.ticket;
}

async function collect(shop: Shop, ticketId: string) {
  await markReady(app, shop.establishmentId, ticketId);
  await markHandedOver(app, shop.establishmentId, ticketId);
}

/** A card with `stamps` collected orders on it. */
async function cardWith(shop: Shop, stamps: number) {
  let token: string | null = null;
  let code = "";
  for (let i = 0; i < stamps; i++) {
    const t = await order(shop);
    const r = await linkTicketToCard(app, t.publicToken, token);
    if (!r.ok) throw new Error(r.reason);
    token = r.card.token;
    code = r.card.code;
    await collect(shop, t.id);
  }
  return { token: token as string, code };
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 8 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 2 });
});

afterAll(async () => {
  await Promise.all([app.end(), worker.end()]);
});

describe("loyalty program", () => {
  it("validates the program settings", () => {
    expect(programSchema.safeParse({ stampsRequired: 1, reward: "x", active: true }).success).toBe(false);
    expect(programSchema.safeParse({ stampsRequired: 31, reward: "x", active: true }).success).toBe(false);
    expect(programSchema.safeParse({ stampsRequired: 5, reward: " ", active: true }).success).toBe(false);
    expect(programSchema.parse({ stampsRequired: "8", reward: " كوب ", active: false })).toEqual({
      kind: "stamps",
      pointsPerRiyal: "1",
      stampsRequired: 8,
      reward: "كوب",
      active: false,
    });
  });

  it("does nothing without an active program", async () => {
    const shop = await newShop(false);
    const t = await order(shop);
    expect(await linkTicketToCard(app, t.publicToken, null)).toEqual({ ok: false, reason: "no_program" });
  });
});

describe("stamps", () => {
  it("gives one stamp per collected order, and only once collected", async () => {
    const shop = await newShop();
    const t = await order(shop);
    const first = await linkTicketToCard(app, t.publicToken, null);
    if (!first.ok) throw new Error(first.reason);
    expect(first.card).toMatchObject({ stamps: 0, pending: 1, rewardsAvailable: 0, establishmentSlug: shop.slug });
    expect(first.card.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    await collect(shop, t.id);
    // Linking the same order again (same or new card) adds nothing.
    expect(await linkTicketToCard(app, t.publicToken, first.card.token)).toMatchObject({ ok: true, linked: false });
    const card = await getCardByToken(app, shop.slug, first.card.token);
    expect(card).toMatchObject({ stamps: 1, pending: 0 });
  });

  it("creates at most one card per order, even when asked many times at once", async () => {
    const shop = await newShop();
    const t = await order(shop);
    const results = await Promise.all(Array.from({ length: 6 }, () => linkTicketToCard(app, t.publicToken, null)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "already_linked")).toHaveLength(5);
    const cards = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ n: number }>("select count(*)::int as n from loyalty_cards where establishment_id = $1", [shop.establishmentId]),
    );
    expect(cards.rows[0].n).toBe(1);
  });

  it("never counts a cancelled, test, old or other shop's order", async () => {
    const shop = await newShop();
    const { token } = await cardWith(shop, 1);

    const cancelled = await order(shop);
    await cancelTicket(app, shop.establishmentId, cancelled.id);
    expect(await linkTicketToCard(app, cancelled.publicToken, token)).toEqual({ ok: false, reason: "not_eligible" });

    const linkedThenCancelled = await order(shop);
    await linkTicketToCard(app, linkedThenCancelled.publicToken, token);
    await cancelTicket(app, shop.establishmentId, linkedThenCancelled.id);

    const old = await order(shop);
    await worker.query("update tickets set created_at = now() - interval '4 days' where id = $1", [old.id]);
    expect(await linkTicketToCard(app, old.publicToken, token)).toEqual({ ok: false, reason: "not_eligible" });

    const other = await newShop();
    const foreign = await order(other);
    expect(await linkTicketToCard(app, foreign.publicToken, token)).toEqual({ ok: false, reason: "card_not_found" });
    expect(await getCardByToken(app, other.slug, token)).toBeNull();
    expect(await getCardByToken(app, shop.slug, token)).toMatchObject({ stamps: 1, pending: 0 });
  });

  it("keeps a card to its own establishment for staff", async () => {
    const shop = await newShop();
    const other = await newShop();
    const { code } = await cardWith(shop, 1);
    expect(await findCardByCode(app, shop.establishmentId, code)).toMatchObject({ stamps: 1 });
    expect(await findCardByCode(app, other.establishmentId, code)).toBeNull();
    expect(await redeemReward(app, other.establishmentId, code, other.userId)).toEqual({ ok: false, reason: "card_not_found" });
  });
});

describe("rewards", () => {
  it("needs enough stamps", async () => {
    const shop = await newShop();
    const { code } = await cardWith(shop, 2);
    expect(await redeemReward(app, shop.establishmentId, code, shop.userId)).toEqual({ ok: false, reason: "not_enough_stamps" });
  });

  it("cannot spend the same stamps twice, even from two devices at once", async () => {
    const shop = await newShop();
    const { code, token } = await cardWith(shop, 7);
    const results = await Promise.all(
      Array.from({ length: 4 }, () => redeemReward(app, shop.establishmentId, code, shop.userId)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok && r.reason === "not_enough_stamps")).toHaveLength(2);
    expect(await getCardByToken(app, shop.slug, token)).toMatchObject({ stamps: 1, rewardsAvailable: 0 });
    expect(await loyaltyStats(app, shop.establishmentId, 90)).toEqual({ cards: 1, activeCards: 1, redemptions: 2, returning: 1 });
    // Each redemption is in the audit log with the cashier who did it.
    const audit = await withTenant(app, shop.establishmentId, (c) =>
      c.query<{ actor_user_id: string; reward: string }>(
        "select actor_user_id, details->>'reward' as reward from audit_events where action = 'reward.redeemed'",
      ),
    );
    expect(audit.rows).toEqual([
      { actor_user_id: shop.userId, reward: "قهوة مجاناً" },
      { actor_user_id: shop.userId, reward: "قهوة مجاناً" },
    ]);
  });
});

describe("deleting a card", () => {
  it("removes the card and its history but keeps the orders", async () => {
    const shop = await newShop();
    const { token, code } = await cardWith(shop, 3);
    await redeemReward(app, shop.establishmentId, code, shop.userId);
    expect(await deleteCard(app, "ly-wrong-slug", token)).toBe(false);
    expect(await deleteCard(app, shop.slug, token)).toBe(true);
    expect(await getCardByToken(app, shop.slug, token)).toBeNull();
    expect(await deleteCard(app, shop.slug, token)).toBe(false);
    const left = await withTenant(app, shop.establishmentId, async (c) => ({
      stamps: (await c.query<{ n: number }>("select count(*)::int as n from loyalty_stamps")).rows[0].n,
      redemptions: (await c.query<{ n: number }>("select count(*)::int as n from loyalty_redemptions")).rows[0].n,
      tickets: (await c.query<{ n: number }>("select count(*)::int as n from tickets")).rows[0].n,
    }));
    expect(left).toEqual({ stamps: 0, redemptions: 0, tickets: 3 });
  });
});
