import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { formatHalalas, halalas } from "@/lib/cart";
import { isPgError, withDbContext } from "./db/tenant";

export const MAX_PROMOS = 50;

export type Promo = {
  id: string;
  code: string;
  kind: "percent" | "amount";
  value: string;
  minTotal: string;
  maxDiscount: string | null;
  endsAt: Date | null;
  maxUses: number | null;
  uses: number;
  active: boolean;
};

export type PromoProblem = "unknown" | "expired" | "used_up" | "below_minimum";

type PromoRow = {
  id: string;
  code: string;
  kind: "percent" | "amount";
  value: string;
  min_total: string;
  max_discount: string | null;
  ends_at: Date | null;
  max_uses: number | null;
  uses: number;
  active: boolean;
};

const COLUMNS = "id, code, kind, value, min_total, max_discount, ends_at, max_uses, uses, active";
const toPromo = (r: PromoRow): Promo => ({
  id: r.id,
  code: r.code,
  kind: r.kind,
  value: r.value,
  minTotal: r.min_total,
  maxDiscount: r.max_discount,
  endsAt: r.ends_at,
  maxUses: r.max_uses,
  uses: r.uses,
  active: r.active,
});

const money = z
  .string()
  .trim()
  .regex(/^\d{1,6}(\.\d{1,2})?$/, "المبلغ رقم، مثل 10 أو 10.50");
const optionalMoney = z.union([z.literal("").transform(() => null), money]).nullish().transform((v) => v ?? null);

export const promoInputSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,20}$/, "الكود من 3 إلى 20 حرفاً إنجليزياً أو رقماً، بلا مسافات"),
    kind: z.enum(["percent", "amount"]),
    value: money,
    minTotal: optionalMoney,
    maxDiscount: optionalMoney,
    /** A calendar day; the code works until the end of it in Riyadh. */
    endsOn: z.union([z.literal(""), z.iso.date()]).nullish().transform((v) => (v ? v : null)),
    maxUses: z
      .string()
      .trim()
      .regex(/^\d{0,6}$/, "عدد المرات رقم صحيح")
      .nullish()
      .transform((v) => (v ? Number(v) : null))
      .refine((v) => v === null || v > 0, "عدد المرات أكبر من صفر"),
  })
  .refine((p) => halalas(p.value) > 0, { message: "قيمة الخصم أكبر من صفر", path: ["value"] })
  .refine((p) => p.kind !== "percent" || halalas(p.value) <= 10_000, { message: "النسبة حتى 100", path: ["value"] })
  .refine((p) => p.maxDiscount === null || halalas(p.maxDiscount) > 0, { message: "أعلى خصم أكبر من صفر", path: ["maxDiscount"] });
export type PromoInput = z.infer<typeof promoInputSchema>;

export async function listPromos(pool: Pool, establishmentId: string): Promise<Promo[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<PromoRow>(`select ${COLUMNS} from promo_codes order by active desc, created_at desc limit $1`, [MAX_PROMOS]);
    return rows.map(toPromo);
  });
}

export async function createPromo(pool: Pool, establishmentId: string, input: PromoInput): Promise<{ ok: true } | { ok: false; reason: "duplicate" | "too_many" | "past" }> {
  try {
    return await withDbContext(pool, { establishmentId }, async (client) => {
      await client.query("select pg_advisory_xact_lock(hashtextextended('promos:' || $1, 0))", [establishmentId]);
      const { rows } = await client.query<{ n: number; past: boolean }>(
        "select count(*)::int as n, coalesce((($1::date + 1)::timestamp at time zone 'Asia/Riyadh') <= now(), false) as past from promo_codes",
        [input.endsOn],
      );
      if (rows[0].past) return { ok: false, reason: "past" } as const;
      if (rows[0].n >= MAX_PROMOS) return { ok: false, reason: "too_many" } as const;
      await client.query(
        `insert into promo_codes (establishment_id, code, kind, value, min_total, max_discount, ends_at, max_uses)
         values ($1, $2, $3, $4::numeric, coalesce($5::numeric, 0), $6::numeric, ($7::date + 1)::timestamp at time zone 'Asia/Riyadh', $8)`,
        [establishmentId, input.code, input.kind, input.value, input.minTotal, input.maxDiscount, input.endsOn, input.maxUses],
      );
      return { ok: true } as const;
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "duplicate" };
    throw error;
  }
}

export async function setPromoActive(pool: Pool, establishmentId: string, id: string, active: boolean): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query("update promo_codes set active = $2 where id = $1", [id, active]);
    return rowCount === 1;
  });
}

export async function deletePromo(pool: Pool, establishmentId: string, id: string): Promise<boolean> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rowCount } = await client.query("delete from promo_codes where id = $1", [id]);
    return rowCount === 1;
  });
}

/** The code as it stands now, for an order of `subtotal` halalas. */
export async function findPromo(client: PoolClient, code: string, subtotal: number): Promise<{ ok: true; promo: Promo } | { ok: false; problem: PromoProblem }> {
  const { rows } = await client.query<PromoRow & { early: boolean; late: boolean }>(
    `select ${COLUMNS}, coalesce(starts_at > now(), false) as early, coalesce(ends_at <= now(), false) as late from promo_codes where code = $1`,
    [code.trim().toUpperCase()],
  );
  const row = rows[0];
  if (!row || !row.active || row.early) return { ok: false, problem: "unknown" };
  if (row.late) return { ok: false, problem: "expired" };
  if (row.max_uses !== null && row.uses >= row.max_uses) return { ok: false, problem: "used_up" };
  if (subtotal < halalas(row.min_total)) return { ok: false, problem: "below_minimum" };
  return { ok: true, promo: toPromo(row) };
}

/** What the code takes off, in halalas: never more than the order. A percentage rounds down, to the halala. */
export function promoDiscount(promo: Pick<Promo, "kind" | "value" | "maxDiscount">, subtotal: number): number {
  // A percentage has two decimals, so its "halalas" are hundredths of a percent.
  const raw = promo.kind === "percent" ? Math.floor((subtotal * halalas(promo.value)) / 10_000) : halalas(promo.value);
  const capped = promo.maxDiscount === null ? raw : Math.min(raw, halalas(promo.maxDiscount));
  return Math.min(capped, subtotal);
}

/** "15%" or "10.00 ر.س" for lists. */
export function promoWorth(promo: Pick<Promo, "kind" | "value">): string {
  return promo.kind === "percent" ? `${formatHalalas(halalas(promo.value)).replace(/\.?0+$/, "")}%` : `${formatHalalas(halalas(promo.value))} ر.س`;
}
