import type { Pool } from "pg";
import { withDbContext } from "./db/tenant";

export const REPORT_DAYS = 90;

export type ReportItem = { name: string; quantity: number; revenue: string };

/** Which days a report covers: the last `days` business days, or two dates, both included. */
export type ReportRange = { days: number } | { from: string; to: string };
export const MAX_REPORT_DAYS = 366;

export type Report = {
  /** Days the report covers. */
  days: number;
  /** Money of collected orders that carry an amount, NUMERIC text in riyals. */
  sales: { orders: number; total: string; average: string | null; discounts: string };
  byType: { pickup: number; table: number; car: number };
  onlineOrders: number;
  /** Online orders the shop refused, and those the customer took back. */
  onlineCancelled: number;
  topItems: ReportItem[];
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
 * Report over the chosen business days of each branch (each branch's own
 * timezone and day start), computed from the stored tickets. Test tickets and,
 * for the order counts and times, cancelled tickets are left out.
 */
export async function getReport(
  pool: Pool,
  establishmentId: string,
  options: { branchId?: string; range?: ReportRange } = {},
): Promise<Report> {
  const range = options.range ?? { days: REPORT_DAYS };
  const dates = "from" in range;
  const days = dates ? Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1 : range.days;
  const params = dates ? [options.branchId ?? null, range.from, range.to] : [options.branchId ?? null, days];
  const inRange = dates
    ? "t.business_date between $2::date and $3::date"
    : "t.business_date > ((now() at time zone b.timezone) - (b.business_day_starts_at - time '00:00'))::date - $2::int";
  const scope = `
    from tickets t join branches b on b.id = t.branch_id
    where not t.is_test and ($1::uuid is null or t.branch_id = $1) and ${inRange}`;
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
       where not t.is_test and ($1::uuid is null or t.branch_id = $1) and ${inRange}
       group by r.stars`,
      params,
    );
    const money = await client.query<{
      orders: number;
      total: string;
      average: string | null;
      discounts: string;
      pickup: number;
      at_table: number;
      car: number;
      online: number;
      online_cancelled: number;
    }>(
      `select count(*) filter (where t.status = 'handed_over' and t.total is not null)::int as orders,
              coalesce(sum(t.total) filter (where t.status = 'handed_over'), 0)::numeric(12, 2)::text as total,
              (avg(t.total) filter (where t.status = 'handed_over'))::numeric(12, 2)::text as average,
              coalesce(sum(t.discount) filter (where t.status = 'handed_over'), 0)::numeric(12, 2)::text as discounts,
              count(*) filter (where t.status <> 'cancelled' and t.order_type = 'pickup')::int as pickup,
              count(*) filter (where t.status <> 'cancelled' and t.order_type = 'table')::int as at_table,
              count(*) filter (where t.status <> 'cancelled' and t.order_type = 'car')::int as car,
              count(*) filter (where t.status <> 'cancelled' and t.created_via = 'online')::int as online,
              count(*) filter (where t.status = 'cancelled' and t.created_via = 'online')::int as online_cancelled
       ${scope}`,
      params,
    );
    // Grouped by the menu item, shown under its latest name; a deleted item keeps its place.
    const top = await client.query<ReportItem>(
      `select (array_agg(i.name_ar order by t.created_at desc))[1] as name, sum(i.quantity)::int as quantity,
              sum(i.quantity * i.unit_price)::numeric(12, 2)::text as revenue
       from ticket_items i join tickets t on t.id = i.ticket_id join branches b on b.id = t.branch_id
       where not t.is_test and t.status <> 'cancelled' and ($1::uuid is null or t.branch_id = $1) and ${inRange}
       group by coalesce(i.item_id::text, i.name_ar) order by 2 desc, 1 limit 10`,
      params,
    );

    const byHour = Array.from({ length: 24 }, () => 0);
    for (const h of hours.rows) byHour[h.hour] = h.orders;
    const byStars = [0, 0, 0, 0, 0];
    for (const s of stars.rows) byStars[s.stars - 1] = s.n;
    const ratingCount = byStars.reduce((a, b) => a + b, 0);
    const t = totals.rows[0];
    const m = money.rows[0];
    return {
      days,
      sales: { orders: m.orders, total: m.total, average: m.average, discounts: m.discounts },
      byType: { pickup: m.pickup, table: m.at_table, car: m.car },
      onlineOrders: m.online,
      onlineCancelled: m.online_cancelled,
      topItems: top.rows,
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
