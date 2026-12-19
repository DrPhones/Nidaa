import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import {
  clearOldRatingComments,
  listRecentRatings,
  ratingInputSchema,
  setGoogleReviewUrl,
  submitRating,
} from "./ratings";
import { createTicket, getCustomerTicket, markHandedOver, markReady, ticketInputSchema } from "./tickets";

let app: Pool;
let worker: Pool;
let ownerPool: Pool;

type Shop = { establishmentId: string; branchId: string };

async function newShop(): Promise<Shop> {
  const establishmentId = randomUUID();
  return withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مقهى', $2)", [
      establishmentId,
      `rt-${establishmentId.slice(0, 8)}`,
    ]);
    const b = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'فرع') returning id", [
      establishmentId,
    ]);
    return { establishmentId, branchId: b.rows[0].id };
  });
}

async function collected(shop: Shop, number: string) {
  const r = await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: shop.branchId, number }), "dashboard");
  if (!r.ok) throw new Error(r.reason);
  await markReady(app, shop.establishmentId, r.ticket.id);
  await markHandedOver(app, shop.establishmentId, r.ticket.id);
  return r.ticket;
}

const rating = (stars: number, comment?: string) => ratingInputSchema.parse({ stars, comment });

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 6 });
  worker = new Pool({ connectionString: inject("workerDatabaseUrl"), max: 2 });
  ownerPool = new Pool({ connectionString: inject("ownerDatabaseUrl"), max: 1 });
});

afterAll(async () => {
  await Promise.all([app.end(), worker.end(), ownerPool.end()]);
});

describe("ratings", () => {
  it("validates stars and the note", () => {
    for (const bad of [{ stars: 0 }, { stars: 6 }, { stars: 2.5 }, { stars: "5" }, { stars: 3, comment: "x".repeat(1001) }]) {
      expect(ratingInputSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 40)).toBe(false);
    }
    expect(ratingInputSchema.parse({ stars: 4, comment: "  " })).toEqual({ stars: 4, comment: null });
  });

  it("asks only after the order is collected", async () => {
    const shop = await newShop();
    const r = await createTicket(app, shop.establishmentId, ticketInputSchema.parse({ branchId: shop.branchId, number: "1" }), "dashboard");
    if (!r.ok) throw new Error(r.reason);
    expect((await getCustomerTicket(app, r.ticket.publicToken))?.canRate).toBe(false);
    expect(await submitRating(app, r.ticket.publicToken, rating(5))).toEqual({ ok: false, reason: "not_collected" });
    expect(await submitRating(app, "A".repeat(22), rating(5))).toEqual({ ok: false, reason: "not_found" });
    expect(await submitRating(app, "bad token", rating(5))).toEqual({ ok: false, reason: "not_found" });
  });

  it("offers the Google review link to every customer after rating, low or high", async () => {
    const shop = await newShop();
    await setGoogleReviewUrl(app, shop.establishmentId, "https://g.page/r/example/review");
    const low = await collected(shop, "2");
    const high = await collected(shop, "3");
    expect(await getCustomerTicket(app, low.publicToken)).toMatchObject({ canRate: true, rated: false, googleReviewUrl: null });
    expect(await submitRating(app, low.publicToken, rating(1, "تأخر الطلب"))).toEqual({
      ok: true,
      googleReviewUrl: "https://g.page/r/example/review",
    });
    expect(await submitRating(app, high.publicToken, rating(5))).toEqual({
      ok: true,
      googleReviewUrl: "https://g.page/r/example/review",
    });
    expect(await getCustomerTicket(app, low.publicToken)).toMatchObject({
      canRate: false,
      rated: true,
      googleReviewUrl: "https://g.page/r/example/review",
    });
  });

  it("accepts one rating per order, even when sent at the same time", async () => {
    const shop = await newShop();
    const t = await collected(shop, "4");
    const results = await Promise.all([rating(5), rating(4), rating(1)].map((input) => submitRating(app, t.publicToken, input)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.reason === "already_rated")).toHaveLength(2);
  });

  it("closes the rating window after three days", async () => {
    const shop = await newShop();
    const t = await collected(shop, "5");
    await worker.query("update tickets set handed_over_at = now() - interval '4 days' where id = $1", [t.id]);
    expect((await getCustomerTicket(app, t.publicToken))?.canRate).toBe(false);
    expect(await submitRating(app, t.publicToken, rating(3))).toEqual({ ok: false, reason: "expired" });
  });

  it("shows notes to the owner only, and clears them after 90 days", async () => {
    const shop = await newShop();
    const other = await newShop();
    const t = await collected(shop, "6");
    await submitRating(app, t.publicToken, rating(2, "القهوة باردة"));
    expect(await listRecentRatings(app, shop.establishmentId)).toMatchObject([{ stars: 2, comment: "القهوة باردة", number: "6" }]);
    expect(await listRecentRatings(app, other.establishmentId)).toEqual([]);
    const seenFromOther = await withTenant(app, other.establishmentId, (c) =>
      c.query<{ n: number }>("select count(*)::int as n from ratings"),
    );
    expect(seenFromOther.rows[0].n).toBe(0);

    // The worker may update the note only; backdate as the owner role (row level security still applies).
    await expect(worker.query("update ratings set created_at = now() where ticket_id = $1", [t.id])).rejects.toThrow(/permission/);
    await withTenant(ownerPool, shop.establishmentId, (c) =>
      c.query("update ratings set created_at = now() - interval '91 days' where ticket_id = $1", [t.id]),
    );
    expect(await clearOldRatingComments(worker)).toBeGreaterThanOrEqual(1);
    expect(await listRecentRatings(app, shop.establishmentId)).toMatchObject([{ stars: 2, comment: null }]);
  });
});
