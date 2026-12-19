import type { Pool } from "pg";
import { withDbContext } from "./db/tenant";

export const REPORT_DAYS = 90;

export type Report = {
  days: number;
  orders: number;
  handedOver: number;
  cancelled: number;
  /** Order to ready, in seconds (null without data). */
  prepAvgSeconds: number | null;
  prepMedianSeconds: number | null;
  /** Ready to collected, in seconds. */
  pickupAvgSeconds: number | null;
  /** Orders by hour of day in the branch's local time, 0-23. */
  byHour: number[];
  /** Orders per business day, oldest first, only days with orders. */
  byDay: { date: string; orders: number }[];
  ratings: { count: number; average: number | null; byStars: number[] };
};

/**
 * Report over the last `days` business days of each branch (each branch's own
 * timezone and day start), computed from the stored tickets. Test tickets and,
 * for the order counts and times, cancelled tickets are left out.
 */
export async function getReport(
  pool: Pool,
  establishmentId: string,
  options: { branchId?: string; days?: number } = {},
): Promise<Report> {
  const days = options.days ?? REPORT_DAYS;
  const params = [options.branchId ?? null, days];
  const scope = `
    from tickets t join branches b on b.id = t.branch_id
    where not t.is_test and ($1::uuid is null or t.branch_id = $1)
      and t.business_date > ((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date - $2::int`;
  return withDbContext(pool, { establishmentId }, async (client) => {
    const totals = await client.query<{
      orders: number;
      handed_over: number;
      cancelled: number;
      prep_avg: number | null;
      prep_median: number | null;
      pickup_avg: number | null;
    }>(
      `select count(*) filter (where t.status <> 'cancelled')::int as orders,
              count(*) filter (where t.status = 'handed_over')::int as handed_over,
              count(*) filter (where t.status = 'cancelled')::int as cancelled,
              (avg(extract(epoch from t.ready_at - t.created_at))
                 filter (where t.ready_at is not null and t.status <> 'cancelled'))::float8 as prep_avg,
              (percentile_cont(0.5) within group (order by extract(epoch from t.ready_at - t.created_at))
                 filter (where t.ready_at is not null and t.status <> 'cancelled'))::float8 as prep_median,
              (avg(extract(epoch from t.handed_over_at - t.ready_at))
                 filter (where t.handed_over_at is not null and t.ready_at is not null))::float8 as pickup_avg
       ${scope}`,
      params,
    );
    const hours = await client.query<{ hour: number; orders: number }>(
      `select extract(hour from t.created_at at time zone b.timezone)::int as hour, count(*)::int as orders
       ${scope} and t.status <> 'cancelled' group by 1`,
      params,
    );
    const daily = await client.query<{ date: string; orders: number }>(
      `select to_char(t.business_date, 'YYYY-MM-DD') as date, count(*)::int as orders
       ${scope} and t.status <> 'cancelled' group by t.business_date order by t.business_date`,
      params,
    );
    const stars = await client.query<{ stars: number; n: number }>(
      `select r.stars, count(*)::int as n from ratings r join tickets t on t.id = r.ticket_id
       join branches b on b.id = t.branch_id
       where not t.is_test and ($1::uuid is null or t.branch_id = $1)
         and t.business_date > ((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date - $2::int
       group by r.stars`,
      params,
    );

    const byHour = Array.from({ length: 24 }, () => 0);
    for (const h of hours.rows) byHour[h.hour] = h.orders;
    const byStars = [0, 0, 0, 0, 0];
    for (const s of stars.rows) byStars[s.stars - 1] = s.n;
    const ratingCount = byStars.reduce((a, b) => a + b, 0);
    const t = totals.rows[0];
    return {
      days,
      orders: t.orders,
      handedOver: t.handed_over,
      cancelled: t.cancelled,
      prepAvgSeconds: t.prep_avg,
      prepMedianSeconds: t.prep_median,
      pickupAvgSeconds: t.pickup_avg,
      byHour,
      byDay: daily.rows,
      ratings: {
        count: ratingCount,
        average: ratingCount ? byStars.reduce((sum, n, i) => sum + n * (i + 1), 0) / ratingCount : null,
        byStars,
      },
    };
  });
}
