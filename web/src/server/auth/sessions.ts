import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import type { BusinessKind } from "@/lib/business-kind";
import { withDbContext } from "../db/tenant";

export const SESSION_TTL_DAYS = 30;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url

export type MemberRole = "owner" | "branch_manager" | "cashier";

export type Membership = {
  establishmentId: string;
  establishmentName: string;
  establishmentSlug: string;
  role: MemberRole;
  branchId: string | null;
  businessKind: BusinessKind;
  /** A shop for showing the product: actions that reach outside it are switched off. */
  isDemo: boolean;
  /** The platform stopped the shop: its people can look, not work. */
  suspended: boolean;
  /** The owner asked to delete the shop on this date; it is erased 30 days later. */
  deletionRequestedAt: Date | null;
};

export type AuthState = {
  userId: string;
  email: string;
  memberships: Membership[];
  /** The establishment the user is working in, if they belong to any. */
  active: Membership | null;
};

function hashToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

export async function createSession(pool: Pool, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const { rows } = await pool.query<{ expires_at: Date }>(
    `insert into sessions (token_hash, user_id, expires_at)
     values ($1, $2, now() + make_interval(days => $3))
     returning expires_at`,
    [hashToken(token), userId, SESSION_TTL_DAYS],
  );
  return { token, expiresAt: rows[0].expires_at };
}

export async function deleteSession(pool: Pool, token: string): Promise<void> {
  if (!TOKEN_PATTERN.test(token)) return;
  await pool.query("delete from sessions where token_hash = $1", [hashToken(token)]);
}

/**
 * Resolves a session token to the signed-in user and their memberships. The
 * memberships are read under the user's own database context, so row level
 * security only returns this user's rows. Returns null for a missing, malformed
 * or expired token.
 */
export async function resolveSession(pool: Pool, token: string | undefined): Promise<AuthState | null> {
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  const { rows } = await pool.query<{ user_id: string; active_establishment_id: string | null }>(
    "select user_id, active_establishment_id from sessions where token_hash = $1 and expires_at > now()",
    [hashToken(token)],
  );
  const session = rows[0];
  if (!session) return null;

  return withDbContext(pool, { userId: session.user_id }, async (client) => {
    const user = await client.query<{ email: string }>("select email from app_users where id = $1", [session.user_id]);
    const { rows: memberRows } = await client.query<{
      establishment_id: string;
      name: string;
      slug: string;
      role: MemberRole;
      branch_id: string | null;
      business_kind: BusinessKind;
      is_demo: boolean;
      suspended: boolean;
      deletion_requested_at: Date | null;
    }>(
      `select m.establishment_id, e.name, e.slug, m.role, m.branch_id, e.business_kind, e.is_demo,
              e.suspended_at is not null as suspended, e.deletion_requested_at
       from memberships m
       join establishments e on e.id = m.establishment_id
       where m.user_id = $1
       order by m.created_at`,
      [session.user_id],
    );
    const memberships = memberRows.map((r) => ({
      establishmentId: r.establishment_id,
      establishmentName: r.name,
      establishmentSlug: r.slug,
      role: r.role,
      branchId: r.branch_id,
      businessKind: r.business_kind,
      isDemo: r.is_demo,
      suspended: r.suspended,
      deletionRequestedAt: r.deletion_requested_at,
    }));
    const active =
      memberships.find((m) => m.establishmentId === session.active_establishment_id) ?? memberships[0] ?? null;
    return { userId: session.user_id, email: user.rows[0].email, memberships, active };
  });
}

/**
 * Switches the session to another establishment. Refuses (returns false) when
 * the user is not a member of it, so a forged id cannot open someone else's data.
 */
export async function setActiveEstablishment(pool: Pool, token: string, establishmentId: string): Promise<boolean> {
  const auth = await resolveSession(pool, token);
  if (!auth || !auth.memberships.some((m) => m.establishmentId === establishmentId)) return false;
  await pool.query("update sessions set active_establishment_id = $2 where token_hash = $1", [
    hashToken(token),
    establishmentId,
  ]);
  return true;
}
