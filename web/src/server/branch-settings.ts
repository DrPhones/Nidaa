import type { Pool } from "pg";
import { z } from "zod";
import { ORDER_TYPES, type OrderType } from "@/lib/business-kind";
import { openState, parseHours, type OpenState, type WeekHours } from "@/lib/hours";
import { withDbContext } from "./db/tenant";
import { atBranchLimit } from "./staff";

/** How a branch takes online orders: on or off, which kinds, opening hours, and a pause for a rush. */

export type BranchSettings = {
  id: string;
  name: string;
  timezone: string;
  ordersEnabled: boolean;
  orderTypes: OrderType[];
  autoAccept: boolean;
  prepMinutes: number | null;
  hours: WeekHours | null;
  pausedUntil: Date | null;
  state: OpenState;
};

export async function getBranchSettings(pool: Pool, establishmentId: string, branchId: string): Promise<BranchSettings | null> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{
      id: string;
      name: string;
      timezone: string;
      orders_enabled: boolean;
      order_types: OrderType[];
      auto_accept: boolean;
      prep_minutes: number | null;
      hours: unknown;
      paused_until: Date | null;
    }>(
      `select id, name, timezone, orders_enabled, order_types, auto_accept, prep_minutes, hours,
              case when orders_paused_until > now() then orders_paused_until end as paused_until
       from branches where id = $1 and closed_at is null`,
      [branchId],
    );
    const r = rows[0];
    if (!r) return null;
    const hours = parseHours(r.hours);
    return {
      id: r.id,
      name: r.name,
      timezone: r.timezone,
      ordersEnabled: r.orders_enabled,
      orderTypes: ORDER_TYPES.filter((t) => r.order_types.includes(t)),
      autoAccept: r.auto_accept,
      prepMinutes: r.prep_minutes,
      hours,
      pausedUntil: r.paused_until,
      state: openState(hours, new Date(), r.timezone),
    };
  });
}

export const orderingInputSchema = z.object({
  enabled: z.boolean(),
  types: z.array(z.enum(ORDER_TYPES)).min(1, "اختر طريقة استلام واحدة على الأقل").max(ORDER_TYPES.length),
  autoAccept: z.boolean(),
  prepMinutes: z
    .string()
    .trim()
    .regex(/^\d{0,3}$/, "وقت التحضير بالدقائق، مثل 15")
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (v >= 1 && v <= 240), "وقت التحضير من 1 إلى 240 دقيقة"),
});

export async function saveOrdering(pool: Pool, establishmentId: string, branchId: string, input: z.infer<typeof orderingInputSchema>): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query(
      "update branches set orders_enabled = $2, order_types = $3, auto_accept = $4, prep_minutes = $5 where id = $1 and closed_at is null",
      [branchId, input.enabled, input.types, input.autoAccept, input.prepMinutes],
    );
    return rowCount === 1;
  });
}

/** null clears the hours: always open. */
export async function saveHours(pool: Pool, establishmentId: string, branchId: string, hours: WeekHours | null): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query("update branches set hours = $2::jsonb where id = $1 and closed_at is null", [branchId, hours && JSON.stringify(hours)]);
    return rowCount === 1;
  });
}

/** Stops new online orders for a while (the kitchen is full), or starts them again with null. */
export async function pauseOrders(pool: Pool, establishmentId: string, branchId: string, minutes: number | null): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query(
      "update branches set orders_paused_until = case when $2::int is null then null else now() + make_interval(mins => $2) end where id = $1 and closed_at is null",
      [branchId, minutes],
    );
    return rowCount === 1;
  });
}

export type CloseBranchResult = "ok" | "not_found" | "last_branch" | "open_orders";

/**
 * Closes a branch for good (it can be reopened): customers, screens and staff
 * no longer see it, while its orders stay in the reports. The shop always keeps
 * one open branch, and a branch with orders in progress is not closed under them.
 */
export async function closeBranch(pool: Pool, establishmentId: string, branchId: string, actingUserId: string): Promise<CloseBranchResult> {
  return withDbContext(pool, { establishmentId, userId: actingUserId }, async (client): Promise<CloseBranchResult> => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('branches:' || $1, 0))", [establishmentId]);
    const { rows } = await client.query<{ id: string }>("select id from branches where closed_at is null");
    if (!rows.some((r) => r.id === branchId)) return "not_found";
    if (rows.length === 1) return "last_branch";
    const active = await client.query(
      "select 1 from tickets where branch_id = $1 and status in ('placed', 'waiting', 'ready', 'seen') and created_at > now() - interval '12 hours' limit 1",
      [branchId],
    );
    if (active.rowCount) return "open_orders";
    await client.query("update branches set closed_at = now(), orders_enabled = false where id = $1", [branchId]);
    await client.query("update screens set revoked_at = now() where branch_id = $1 and revoked_at is null", [branchId]);
    return "ok";
  });
}

export type ReopenBranchResult = "ok" | "not_found" | "too_many";

/** Opens a closed branch again, under the same lock and the same limit as adding one. */
export async function reopenBranch(pool: Pool, establishmentId: string, branchId: string, actingUserId: string): Promise<ReopenBranchResult> {
  return withDbContext(pool, { establishmentId, userId: actingUserId }, async (client): Promise<ReopenBranchResult> => {
    await client.query("select pg_advisory_xact_lock(hashtextextended('branches:' || $1, 0))", [establishmentId]);
    if (await atBranchLimit(client)) return "too_many";
    const { rowCount } = await client.query("update branches set closed_at = null where id = $1 and closed_at is not null", [branchId]);
    return rowCount === 1 ? "ok" : "not_found";
  });
}
