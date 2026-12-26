import type { Pool } from "pg";
import { withDbContext } from "./db/tenant";

export type AuditAction =
  | "staff.added"
  | "staff.removed"
  | "staff.role_changed"
  | "item.price_changed"
  | "reward.redeemed"
  | "shop.renamed"
  | "shop.deletion_requested"
  | "shop.deletion_cancelled"
  | "branch.closed"
  | "branch.reopened"
  | "order.payment_changed"
  | "campaign.sent";

export type AuditEvent = {
  id: string;
  action: AuditAction;
  /** Email of the user who acted; null if they are no longer in the team or none was signed in. */
  actorEmail: string | null;
  details: Record<string, string | number | null>;
  createdAt: Date;
};

export const AUDIT_PAGE_SIZE = 200;

/** The establishment's newest audit events. Rows are written by database triggers (migration 0013). */
export function listAuditEvents(pool: Pool, establishmentId: string): Promise<AuditEvent[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{
      id: string;
      action: AuditAction;
      actor_email: string | null;
      details: Record<string, string | number | null>;
      created_at: Date;
    }>(
      `select a.id::text, a.action, u.email as actor_email, a.details, a.created_at
       from audit_events a left join app_users u on u.id = a.actor_user_id
       order by a.created_at desc, a.id desc
       limit $1`,
      [AUDIT_PAGE_SIZE],
    );
    return rows.map((r) => ({ id: r.id, action: r.action, actorEmail: r.actor_email, details: r.details, createdAt: r.created_at }));
  });
}
