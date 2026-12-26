import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withTenant } from "./db/tenant";
import { getReport } from "./reports";

let app: Pool;

type Shop = { establishmentId: string; branchId: string; otherBranchId: string };

async function newShop(): Promise<Shop> {
  const establishmentId = randomUUID();
  return withTenant(app, establishmentId, async (c) => {
    await c.query("insert into establishments (id, name, slug) values ($1, 'مطعم', $2)", [
      establishmentId,
      `rp-${establishmentId.slice(0, 8)}`,
    ]);
    const b1 = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'أ') returning id", [
      establishmentId,
    ]);
    const b2 = await c.query<{ id: string }>("insert into branches (establishment_id, name) values ($1, 'ب') returning id", [
      establishmentId,
    ]);
    return { establishmentId, branchId: b1.rows[0].id, otherBranchId: b2.rows[0].id };
  });
}

type Seed = {
  branchId?: string;
  daysAgo: number;
  /** UTC time of day the order was placed, "HH:MM". */
  at: string;
  prepMin?: number;
  pickupMin?: number;
  status?: "waiting" | "ready" | "handed_over" | "cancelled";
  isTest?: boolean;
  stars?: number;
};

let counter = 0;

/** Inserts a past ticket with exact times (the status trigger only checks updates). */
async function seed(shop: Shop, s: Seed): Promise<void> {
  counter++;
  await withTenant(app, shop.establishmentId, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `with v as (select (date_trunc('day', now() at time zone 'UTC') - make_interval(days => $3) + $4::time) at time zone 'UTC' as created)
       insert into tickets (establishment_id, branch_id, business_date, number, public_token, created_via, status, is_test,
                            created_at, ready_at, handed_over_at, cancelled_at)
       select $1, $2, (v.created at time zone 'Asia/Riyadh' - interval '4 hours')::date, $5, $6, 'dashboard', $7::text::ticket_status, $8,
              v.created,
              case when $9::int is null then null else v.created + make_interval(mins => $9) end,
              case when $10::int is null then null else v.created + make_interval(mins => $9 + $10) end,
              case when $7::text = 'cancelled' then v.created + interval '1 minute' end
       from v returning id`,
      [
        shop.establishmentId,
        s.branchId ?? shop.branchId,
        s.daysAgo,
        s.at,
        `R${counter}`,
        randomUUID().replace(/-/g, "").slice(0, 22),
        s.status ?? (s.pickupMin !== undefined ? "handed_over" : s.prepMin !== undefined ? "ready" : "waiting"),
        s.isTest ?? false,
        s.prepMin ?? null,
        s.pickupMin ?? null,
      ],
    );
    if (s.stars) {
      await c.query("insert into ratings (establishment_id, ticket_id, stars) values ($1, $2, $3)", [
        shop.establishmentId,
        rows[0].id,
        s.stars,
      ]);
    }
  });
}

beforeAll(() => {
  app = new Pool({ connectionString: inject("appDatabaseUrl"), max: 4 });
});

afterAll(async () => {
  await app.end();
});

describe("reports", () => {
  it("matches a manual count of 20 tickets and leaves out cancelled, test and old ones", async () => {
    const shop = await newShop();
    const prep = [5, 7, 9, 11, 6, 8, 10, 12, 4, 14, 5, 7, 9, 11, 6, 8, 10, 12, 4, 14];
    const pickup = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 1, 2, 3, 4, 1, 2, 3, 4, 1, 2];
    // 09:00 UTC = 12:00 Riyadh for the first ten, 15:00 UTC = 18:00 Riyadh for the rest.
    for (let i = 0; i < 20; i++) {
      await seed(shop, {
        daysAgo: 1 + (i % 3),
        at: i < 10 ? "09:00" : "15:00",
        prepMin: prep[i],
        pickupMin: pickup[i],
        stars: i < 5 ? 5 : i < 8 ? 2 : undefined,
      });
    }
    await seed(shop, { daysAgo: 1, at: "10:00", status: "cancelled" });
    await seed(shop, { daysAgo: 1, at: "10:00", status: "cancelled" });
    await seed(shop, { daysAgo: 1, at: "10:00", prepMin: 99, pickupMin: 99, isTest: true, stars: 1 });
    await seed(shop, { daysAgo: 120, at: "10:00", prepMin: 99, pickupMin: 99, stars: 1 });

    const report = await getReport(app, shop.establishmentId);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const sorted = [...prep].sort((a, b) => a - b);
    expect(report.orders).toBe(20);
    expect(report.handedOver).toBe(20);
    expect(report.cancelled).toBe(2);
    expect(report.prepAvgSeconds).toBeCloseTo(mean(prep) * 60, 6);
    expect(report.prepMedianSeconds).toBeCloseTo(((sorted[9] + sorted[10]) / 2) * 60, 6);
    expect(report.pickupAvgSeconds).toBeCloseTo(mean(pickup) * 60, 6);
    expect(report.byHour[12]).toBe(10);
    expect(report.byHour[18]).toBe(10);
    expect(report.byHour.reduce((a, b) => a + b, 0)).toBe(20);
    expect(report.byDay.reduce((a, d) => a + d.orders, 0)).toBe(20);
    expect(report.byDay).toHaveLength(3);
    expect(report.ratings).toEqual({ count: 8, average: (5 * 5 + 3 * 2) / 8, byStars: [0, 3, 0, 0, 5] });
  });

  it("shows hours in the branch's local time", async () => {
    const shop = await newShop();
    // 23:30 UTC is 02:30 in Riyadh the next day.
    await seed(shop, { daysAgo: 2, at: "23:30", prepMin: 5 });
    const report = await getReport(app, shop.establishmentId);
    expect(report.byHour[2]).toBe(1);
    expect(report.byHour[23]).toBe(0);
  });

  it("filters by branch and never shows another establishment's tickets", async () => {
    const shop = await newShop();
    await seed(shop, { daysAgo: 1, at: "09:00", prepMin: 5 });
    await seed(shop, { branchId: shop.otherBranchId, daysAgo: 1, at: "09:00", prepMin: 5 });
    expect((await getReport(app, shop.establishmentId)).orders).toBe(2);
    expect((await getReport(app, shop.establishmentId, { branchId: shop.otherBranchId })).orders).toBe(1);
    const other = await newShop();
    expect(await getReport(app, other.establishmentId)).toMatchObject({ orders: 0, prepAvgSeconds: null, ratings: { count: 0 } });
    expect((await getReport(app, other.establishmentId, { branchId: shop.branchId })).orders).toBe(0);
  });
});
