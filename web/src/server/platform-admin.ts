import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { BusinessKind } from "@/lib/business-kind";
import { withDbContext } from "./db/tenant";

/**
 * Running the platform: shops, plans, subscriptions and manual invoices. Every
 * function opens platform mode with the signed-in user's id; the database lets
 * it work only when that user is a platform administrator (migration 0023).
 */

const asAdmin = <T>(pool: Pool, userId: string, work: (client: PoolClient) => Promise<T>) => withDbContext(pool, { userId, platform: true }, work);

export async function isPlatformAdmin(pool: Pool, userId: string): Promise<boolean> {
  return withDbContext(pool, { userId }, async (client) => {
    const { rowCount } = await client.query("select 1 from platform_admins where user_id = $1", [userId]);
    return rowCount === 1;
  });
}

export type SubscriptionStatus = "trial" | "active" | "past_due" | "cancelled";
export type Shop = {
  id: string;
  name: string;
  slug: string;
  kind: BusinessKind;
  createdAt: Date;
  isDemo: boolean;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  deletionRequestedAt: Date | null;
  ownerEmail: string | null;
  branches: number;
  orders30d: number;
  lastOrderAt: Date | null;
  planId: string | null;
  planName: string | null;
  status: SubscriptionStatus | null;
  periodEndsOn: string | null;
  unpaid: string;
};

export async function listShops(pool: Pool, userId: string): Promise<Shop[]> {
  return asAdmin(pool, userId, async (client) => {
    const { rows } = await client.query<{
      id: string;
      name: string;
      slug: string;
      business_kind: BusinessKind;
      created_at: Date;
      is_demo: boolean;
      suspended_at: Date | null;
      suspended_reason: string | null;
      deletion_requested_at: Date | null;
      owner_email: string | null;
      branches: number;
      orders_30d: number;
      last_order_at: Date | null;
      plan_id: string | null;
      plan_name: string | null;
      status: SubscriptionStatus | null;
      period_ends_on: string | null;
      unpaid: string;
    }>(
      `select e.*, s.plan_id, p.name_ar as plan_name, s.status, to_char(s.period_ends_on, 'YYYY-MM-DD') as period_ends_on,
              (select coalesce(sum(i.amount), 0)::text from platform_invoices i where i.establishment_id = e.id and i.paid_at is null and i.void_at is null) as unpaid
       from platform_shops() e left join subscriptions s on s.establishment_id = e.id left join plans p on p.id = s.plan_id
       order by e.is_demo, e.created_at desc`,
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      kind: r.business_kind,
      createdAt: r.created_at,
      isDemo: r.is_demo,
      suspendedAt: r.suspended_at,
      suspendedReason: r.suspended_reason,
      deletionRequestedAt: r.deletion_requested_at,
      ownerEmail: r.owner_email,
      branches: r.branches,
      orders30d: r.orders_30d,
      lastOrderAt: r.last_order_at,
      planId: r.plan_id,
      planName: r.plan_name,
      status: r.status,
      periodEndsOn: r.period_ends_on,
      unpaid: r.unpaid,
    }));
  });
}

/** Stops a shop (customers see nothing, its people cannot work) with a reason, or starts it again with null. */
export async function setSuspended(pool: Pool, userId: string, shopId: string, reason: string | null): Promise<boolean> {
  return asAdmin(pool, userId, async (client) => {
    const { rows } = await client.query<{ ok: boolean }>("select platform_set_suspended($1, $2) as ok", [shopId, reason]);
    return rows[0].ok;
  });
}

const money = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,2})?$/, "المبلغ رقم، مثل 149 أو 149.50");

export const planSchema = z.object({
  nameAr: z.string().trim().min(1, "اكتب اسم الباقة").max(60),
  nameEn: z.string().trim().max(60).transform((v) => v || null),
  monthlyPrice: money,
  yearlyPrice: z.union([z.literal("").transform(() => null), money]),
  maxBranches: z
    .string()
    .trim()
    .regex(/^\d{0,2}$/, "عدد الفروع رقم")
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (v >= 1 && v <= 20), "من 1 إلى 20 فرعاً"),
  featuresAr: z.string().trim().max(2000),
  featuresEn: z.string().trim().max(2000),
  published: z.boolean(),
});
export type PlanInput = z.infer<typeof planSchema>;
export type Plan = PlanInput & { id: string };

type PlanRow = {
  id: string;
  name_ar: string;
  name_en: string | null;
  monthly_price: string;
  yearly_price: string | null;
  max_branches: number | null;
  features_ar: string;
  features_en: string;
  published: boolean;
};
const PLAN_COLUMNS = "id, name_ar, name_en, monthly_price, yearly_price, max_branches, features_ar, features_en, published";
const toPlan = (r: PlanRow): Plan => ({
  id: r.id,
  nameAr: r.name_ar,
  nameEn: r.name_en,
  monthlyPrice: r.monthly_price,
  yearlyPrice: r.yearly_price,
  maxBranches: r.max_branches,
  featuresAr: r.features_ar,
  featuresEn: r.features_en,
  published: r.published,
});

export async function listPlans(pool: Pool, userId: string): Promise<Plan[]> {
  return asAdmin(pool, userId, async (client) => {
    const { rows } = await client.query<PlanRow>(`select ${PLAN_COLUMNS} from plans where archived_at is null order by monthly_price, created_at`);
    return rows.map(toPlan);
  });
}

/** Plans on the public pricing page: row level security shows published ones only. */
export async function listPublishedPlans(pool: Pool): Promise<Plan[]> {
  return withDbContext(pool, {}, async (client) => {
    const { rows } = await client.query<PlanRow>(`select ${PLAN_COLUMNS} from plans where published and archived_at is null order by monthly_price, created_at`);
    return rows.map(toPlan);
  });
}

export async function savePlan(pool: Pool, userId: string, id: string | null, input: PlanInput): Promise<boolean> {
  return asAdmin(pool, userId, async (client) => {
    const values = [input.nameAr, input.nameEn, input.monthlyPrice, input.yearlyPrice, input.maxBranches, input.featuresAr, input.featuresEn, input.published];
    const { rowCount } = id
      ? await client.query(
          `update plans set name_ar = $1, name_en = $2, monthly_price = $3::numeric, yearly_price = $4::numeric, max_branches = $5,
                  features_ar = $6, features_en = $7, published = $8 where id = $9`,
          [...values, id],
        )
      : await client.query(
          `insert into plans (name_ar, name_en, monthly_price, yearly_price, max_branches, features_ar, features_en, published)
           values ($1, $2, $3::numeric, $4::numeric, $5, $6, $7, $8)`,
          values,
        );
    return rowCount === 1;
  });
}

/** Takes a plan off every list. Shops already on it stay on it. */
export async function archivePlan(pool: Pool, userId: string, id: string): Promise<boolean> {
  return asAdmin(pool, userId, async (client) => {
    const { rowCount } = await client.query("update plans set archived_at = now(), published = false where id = $1 and archived_at is null", [id]);
    return rowCount === 1;
  });
}

export const subscriptionSchema = z.object({
  planId: z.union([z.literal("").transform(() => null), z.uuid()]),
  status: z.enum(["trial", "active", "past_due", "cancelled"]),
  periodEndsOn: z.union([z.literal("").transform(() => null), z.iso.date("التاريخ غير صحيح")]),
});

export async function saveSubscription(pool: Pool, userId: string, shopId: string, input: z.infer<typeof subscriptionSchema>): Promise<void> {
  await asAdmin(pool, userId, (client) =>
    client.query(
      `insert into subscriptions (establishment_id, plan_id, status, period_ends_on) values ($1, $2, $3, $4)
       on conflict (establishment_id) do update set plan_id = excluded.plan_id, status = excluded.status, period_ends_on = excluded.period_ends_on, updated_at = now()`,
      [shopId, input.planId, input.status, input.periodEndsOn],
    ),
  );
}

export type Invoice = { id: string; number: string; description: string; amount: string; issuedOn: string; dueOn: string | null; paidAt: Date | null; voidAt: Date | null };
const INVOICE_COLUMNS = `id, number::text, description, amount, to_char(issued_on, 'YYYY-MM-DD') as "issuedOn", to_char(due_on, 'YYYY-MM-DD') as "dueOn", paid_at as "paidAt", void_at as "voidAt"`;

export const invoiceSchema = z.object({
  description: z.string().trim().min(1, "اكتب وصف الفاتورة").max(200),
  amount: money.refine((v) => Number(v) > 0, "المبلغ أكبر من صفر"),
  dueOn: z.union([z.literal("").transform(() => null), z.iso.date("التاريخ غير صحيح")]),
});

export async function shopInvoices(pool: Pool, userId: string, shopId: string): Promise<Invoice[]> {
  return asAdmin(pool, userId, async (client) => {
    const { rows } = await client.query<Invoice>(`select ${INVOICE_COLUMNS} from platform_invoices where establishment_id = $1 order by platform_invoices.number desc limit 100`, [shopId]);
    return rows;
  });
}

export async function addInvoice(pool: Pool, userId: string, shopId: string, input: z.infer<typeof invoiceSchema>): Promise<void> {
  await asAdmin(pool, userId, (client) =>
    client.query("insert into platform_invoices (establishment_id, description, amount, due_on) values ($1, $2, $3::numeric, $4)", [shopId, input.description, input.amount, input.dueOn]),
  );
}

/** Marks an open invoice paid or void. A settled invoice is never changed again: a correction is a new invoice. */
export async function settleInvoice(pool: Pool, userId: string, invoiceId: string, as: "paid" | "void"): Promise<boolean> {
  return asAdmin(pool, userId, async (client) => {
    const { rowCount } = await client.query(
      `update platform_invoices set ${as === "paid" ? "paid_at" : "void_at"} = now() where id = $1 and paid_at is null and void_at is null`,
      [invoiceId],
    );
    return rowCount === 1;
  });
}

// ---- The shop's own view ----

export type OwnSubscription = { plan: Plan | null; status: SubscriptionStatus; periodEndsOn: string | null; invoices: Invoice[] };

export async function ownSubscription(pool: Pool, establishmentId: string): Promise<OwnSubscription | null> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ plan_id: string | null; status: SubscriptionStatus; ends: string | null }>(
      "select plan_id, status, to_char(period_ends_on, 'YYYY-MM-DD') as ends from subscriptions",
    );
    const invoices = await client.query<Invoice>(`select ${INVOICE_COLUMNS} from platform_invoices where void_at is null order by platform_invoices.number desc limit 50`);
    if (!rows[0] && invoices.rows.length === 0) return null;
    const plan = rows[0]?.plan_id ? await client.query<PlanRow>(`select ${PLAN_COLUMNS} from plans where id = $1`, [rows[0].plan_id]) : null;
    return { plan: plan?.rows[0] ? toPlan(plan.rows[0]) : null, status: rows[0]?.status ?? "trial", periodEndsOn: rows[0]?.ends ?? null, invoices: invoices.rows };
  });
}
