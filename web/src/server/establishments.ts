import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { BUSINESS, BUSINESS_KINDS } from "@/lib/business-kind";
import { isPgError, withDbContext } from "./db/tenant";

export const MAX_OWNED_ESTABLISHMENTS = 5;

export const newEstablishmentSchema = z.object({
  name: z.string().trim().min(1, "اكتب اسم المنشأة").max(120, "الاسم طويل"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{2,39}$/, "الرابط من 3 إلى 40 حرفاً إنجليزياً صغيراً أو رقماً أو شرطة")
    // The demo shops live there (src/server/demo).
    .refine((slug) => !slug.startsWith("demo-"), "هذا الرابط محجوز. اختر رابطاً آخر."),
  branchName: z.string().trim().min(1, "اكتب اسم الفرع").max(120, "الاسم طويل"),
  kind: z.enum(BUSINESS_KINDS).default("restaurant"),
});

export type NewEstablishment = z.input<typeof newEstablishmentSchema>;

export type CreateEstablishmentResult =
  | { ok: true; establishmentId: string }
  | { ok: false; reason: "slug_taken" | "limit_reached" };

/**
 * Creates an establishment, its first branch and the caller's owner
 * membership in one transaction. `userId` comes from the verified session.
 */
export async function createEstablishment(
  pool: Pool,
  userId: string,
  input: NewEstablishment,
): Promise<CreateEstablishmentResult> {
  const establishmentId = randomUUID();
  try {
    return await withDbContext(pool, { userId, establishmentId }, async (client) => {
      // Serialize per user so two parallel requests cannot both pass the limit.
      await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`owner:${userId}`]);
      const { rows } = await client.query<{ n: number }>(
        "select count(*)::int as n from memberships where user_id = $1 and role = 'owner'",
        [userId],
      );
      if (rows[0].n >= MAX_OWNED_ESTABLISHMENTS) return { ok: false, reason: "limit_reached" } as const;

      const kind = input.kind ?? "restaurant";
      await client.query("insert into establishments (id, name, slug, business_kind) values ($1, $2, $3, $4)", [
        establishmentId,
        input.name,
        input.slug,
        kind,
      ]);
      await client.query("insert into branches (establishment_id, name, order_types) values ($1, $2, $3)", [
        establishmentId,
        input.branchName,
        BUSINESS[kind].orderTypes,
      ]);
      await client.query("insert into memberships (establishment_id, user_id, role) values ($1, $2, 'owner')", [
        establishmentId,
        userId,
      ]);
      return { ok: true, establishmentId } as const;
    });
  } catch (error) {
    if (isPgError(error, "23505")) return { ok: false, reason: "slug_taken" };
    throw error;
  }
}

export const shopSettingsSchema = z.object({ name: newEstablishmentSchema.shape.name, kind: z.enum(BUSINESS_KINDS) });

/** The shop's name and what it makes. The link stays: it is printed on tables and receipts. */
export async function updateShop(pool: Pool, establishmentId: string, actingUserId: string, input: z.infer<typeof shopSettingsSchema>): Promise<void> {
  await withDbContext(pool, { establishmentId, userId: actingUserId }, (client) =>
    client.query("update establishments set name = $2, business_kind = $3 where id = $1", [establishmentId, input.name, input.kind]),
  );
}

/** Hides the shop from customers at once and erases it after 30 days; the owner can change their mind until then. */
export async function setDeletionRequested(pool: Pool, establishmentId: string, actingUserId: string, requested: boolean): Promise<void> {
  await withDbContext(pool, { establishmentId, userId: actingUserId }, (client) =>
    client.query(
      "update establishments set deletion_requested_at = case when $2 then coalesce(deletion_requested_at, now()) end where id = $1",
      [establishmentId, requested],
    ),
  );
}

export const ERASE_AFTER_DAYS = 30;

export type Branch = { id: string; name: string };

export async function listBranches(pool: Pool, establishmentId: string): Promise<Branch[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<Branch>("select id, name from branches where closed_at is null order by created_at");
    return rows;
  });
}
