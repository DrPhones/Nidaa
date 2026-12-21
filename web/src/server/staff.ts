import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { emailSchema } from "./auth/login-codes";
import { isPgError, withDbContext } from "./db/tenant";

export const MAX_MEMBERS = 50;
export const MAX_BRANCHES = 20;

export type StaffRole = "branch_manager" | "cashier";

export const staffInputSchema = z.object({
  email: emailSchema,
  role: z.enum(["branch_manager", "cashier"]),
  branchId: z.uuid("اختر الفرع"),
});
export type StaffInput = z.infer<typeof staffInputSchema>;

export type StaffMember = {
  userId: string;
  email: string;
  role: "owner" | StaffRole;
  branchId: string | null;
  createdAt: Date;
};

export type AddStaffResult = { ok: true } | { ok: false; reason: "already_member" | "branch_not_found" | "too_many" };

/**
 * Gives an email address access to one branch. The person signs in with a
 * code sent to that address; nothing else is needed. Owners are not added here.
 */
/** `actingUserId` is the signed-in owner; the audit log records them as the actor. */
export async function addStaff(
  pool: Pool,
  establishmentId: string,
  input: StaffInput,
  actingUserId: string,
): Promise<AddStaffResult> {
  const { rows } = await pool.query<{ id: string }>("select auth_upsert_user($1) as id", [input.email]);
  const userId = rows[0].id;
  try {
    return await withDbContext(pool, { establishmentId, userId: actingUserId }, async (client): Promise<AddStaffResult> => {
      await client.query("select pg_advisory_xact_lock(hashtextextended('members:' || $1, 0))", [establishmentId]);
      const { rows: count } = await client.query<{ n: number }>("select count(*)::int as n from memberships");
      if (count[0].n >= MAX_MEMBERS) return { ok: false, reason: "too_many" };
      const res = await client.query(
        `insert into memberships (establishment_id, user_id, role, branch_id) values ($1, $2, $3, $4)
         on conflict (establishment_id, user_id) do nothing`,
        [establishmentId, userId, input.role, input.branchId],
      );
      return res.rowCount === 1 ? { ok: true } : { ok: false, reason: "already_member" };
    });
  } catch (error) {
    // The composite foreign key refuses a branch of another establishment.
    if (isPgError(error, "23503")) return { ok: false, reason: "branch_not_found" };
    throw error;
  }
}

export async function listStaff(pool: Pool, establishmentId: string): Promise<StaffMember[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{
      user_id: string;
      email: string;
      role: StaffMember["role"];
      branch_id: string | null;
      created_at: Date;
    }>(
      `select m.user_id, u.email, m.role, m.branch_id, m.created_at
       from memberships m join app_users u on u.id = m.user_id
       order by case m.role when 'owner' then 0 when 'branch_manager' then 1 else 2 end, m.created_at
       limit $1`,
      [MAX_MEMBERS],
    );
    return rows.map((r) => ({ userId: r.user_id, email: r.email, role: r.role, branchId: r.branch_id, createdAt: r.created_at }));
  });
}

/** Removes a manager or cashier; access ends on their next request. Owners cannot be removed here. */
export async function removeStaff(pool: Pool, establishmentId: string, userId: string, actingUserId: string): Promise<boolean> {
  if (userId === actingUserId) return false;
  return withDbContext(pool, { establishmentId, userId: actingUserId }, async (client) => {
    const res = await client.query("delete from memberships where user_id = $1 and role <> 'owner'", [userId]);
    return res.rowCount === 1;
  });
}

// ---- Branches ----

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "الوقت بصيغة 04:00");

export const branchInputSchema = z.object({
  name: z.string().trim().min(1, "اكتب اسم الفرع").max(120),
  timezone: z.string().trim().min(1).max(64),
  dayStartsAt: timeSchema,
});
export type BranchInput = z.infer<typeof branchInputSchema>;

export type BranchDetails = { id: string; name: string; timezone: string; dayStartsAt: string };

export type SaveBranchResult =
  | { ok: true; id: string }
  | { ok: false; reason: "bad_timezone" | "too_many" | "not_found" | "duplicate_name" };

/** Branch names compare without case and extra spaces: «فرع العليا» and « فرع  العليا » are the same branch. */
const SAME_NAME = `lower(regexp_replace(btrim(name), '\\s+', ' ', 'g')) = lower(regexp_replace(btrim($1::text), '\\s+', ' ', 'g'))`;

/** Takes the establishment's branch lock: adds and renames run one at a time, so two can't create the same name. */
async function lockBranches(client: PoolClient, establishmentId: string) {
  await client.query("select pg_advisory_xact_lock(hashtextextended('branches:' || $1, 0))", [establishmentId]);
}

async function nameTaken(client: PoolClient, name: string, exceptId: string | null): Promise<boolean> {
  const { rows } = await client.query(
    `select 1 from branches where ${SAME_NAME} and ($2::uuid is null or id <> $2::uuid) limit 1`,
    [name, exceptId],
  );
  return rows.length > 0;
}

async function validTimezone(pool: Pool, timezone: string): Promise<boolean> {
  const { rows } = await pool.query("select 1 from pg_timezone_names where name = $1", [timezone]);
  return rows.length === 1;
}

export async function listBranchDetails(pool: Pool, establishmentId: string): Promise<BranchDetails[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ id: string; name: string; timezone: string; day_start: string }>(
      "select id, name, timezone, to_char(business_day_starts_at, 'HH24:MI') as day_start from branches order by created_at",
    );
    return rows.map((r) => ({ id: r.id, name: r.name, timezone: r.timezone, dayStartsAt: r.day_start }));
  });
}

export async function addBranch(pool: Pool, establishmentId: string, input: BranchInput): Promise<SaveBranchResult> {
  if (!(await validTimezone(pool, input.timezone))) return { ok: false, reason: "bad_timezone" };
  return withDbContext(pool, { establishmentId }, async (client): Promise<SaveBranchResult> => {
    await lockBranches(client, establishmentId);
    const { rows: count } = await client.query<{ n: number }>("select count(*)::int as n from branches");
    if (count[0].n >= MAX_BRANCHES) return { ok: false, reason: "too_many" };
    if (await nameTaken(client, input.name, null)) return { ok: false, reason: "duplicate_name" };
    const { rows } = await client.query<{ id: string }>(
      `insert into branches (establishment_id, name, timezone, business_day_starts_at) values ($1, $2, $3, $4::time)
       returning id`,
      [establishmentId, input.name, input.timezone, input.dayStartsAt],
    );
    return { ok: true, id: rows[0].id };
  });
}

/**
 * Changes a branch's name, timezone or day start. Existing tickets keep the
 * business day they were created on; new tickets use the new settings.
 */
export async function updateBranch(
  pool: Pool,
  establishmentId: string,
  branchId: string,
  input: BranchInput,
): Promise<SaveBranchResult> {
  if (!(await validTimezone(pool, input.timezone))) return { ok: false, reason: "bad_timezone" };
  return withDbContext(pool, { establishmentId }, async (client): Promise<SaveBranchResult> => {
    await lockBranches(client, establishmentId);
    if (await nameTaken(client, input.name, branchId)) return { ok: false, reason: "duplicate_name" };
    const res = await client.query(
      "update branches set name = $2, timezone = $3, business_day_starts_at = $4::time where id = $1",
      [branchId, input.name, input.timezone, input.dayStartsAt],
    );
    return res.rowCount === 1 ? { ok: true, id: branchId } : { ok: false, reason: "not_found" };
  });
}
