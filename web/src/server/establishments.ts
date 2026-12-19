import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { isPgError, withDbContext } from "./db/tenant";

export const MAX_OWNED_ESTABLISHMENTS = 5;

export const newEstablishmentSchema = z.object({
  name: z.string().trim().min(1, "اكتب اسم المنشأة").max(120, "الاسم طويل"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{2,39}$/, "الرابط من 3 إلى 40 حرفاً إنجليزياً صغيراً أو رقماً أو شرطة"),
  branchName: z.string().trim().min(1, "اكتب اسم الفرع").max(120, "الاسم طويل"),
});

export type NewEstablishment = z.infer<typeof newEstablishmentSchema>;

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

      await client.query("insert into establishments (id, name, slug) values ($1, $2, $3)", [
        establishmentId,
        input.name,
        input.slug,
      ]);
      await client.query("insert into branches (establishment_id, name) values ($1, $2)", [
        establishmentId,
        input.branchName,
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

export type Branch = { id: string; name: string };

export async function listBranches(pool: Pool, establishmentId: string): Promise<Branch[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<Branch>("select id, name from branches order by created_at");
    return rows;
  });
}
