import type { Pool } from "pg";
import { IDEMPOTENCY_TTL_HOURS } from "./api-keys";

export const MAX_JOB_ATTEMPTS = 5;
const LOCK_SECONDS = 60;

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string; tag: string };

/** Delivers one Web Push message. "gone" means the subscription no longer exists. */
export interface Pusher {
  send(target: PushTarget, message: PushMessage, topic: string): Promise<"sent" | "gone">;
}

type ClaimedJob = { id: string; establishment_id: string; kind: string; ticket_id: string | null; attempts: number };

/**
 * Claims due jobs (FOR UPDATE SKIP LOCKED, so parallel workers never take the
 * same job), runs each, and records the outcome. Runs as the worker role.
 *
 * Delivery is at least once: a crash after sending but before recording can
 * repeat a ring. Each push carries a per-ticket topic, so the push service
 * replaces an undelivered duplicate instead of showing two.
 */
export async function processDueJobs(pool: Pool, pusher: Pusher, limit = 20): Promise<number> {
  const { rows: jobs } = await pool.query<ClaimedJob>(
    `update jobs j set locked_until = now() + make_interval(secs => $2), attempts = j.attempts + 1
     where j.id in (
       select id from jobs
       where done_at is null and run_at <= now() and (locked_until is null or locked_until < now())
       order by run_at
       limit $1
       for update skip locked
     )
     returning j.id, j.establishment_id, j.kind, j.ticket_id, j.attempts`,
    [limit, LOCK_SECONDS],
  );

  for (const job of jobs) {
    try {
      if (job.kind === "ticket_ready_push" && job.ticket_id) {
        await ringTicket(pool, job.ticket_id, pusher);
      }
      await pool.query("update jobs set done_at = now(), locked_until = null, last_error = null where id = $1", [job.id]);
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      if (job.attempts >= MAX_JOB_ATTEMPTS) {
        await pool.query("update jobs set done_at = now(), locked_until = null, last_error = $2 where id = $1", [job.id, message]);
      } else {
        await pool.query(
          "update jobs set run_at = now() + interval '30 seconds', locked_until = null, last_error = $2 where id = $1",
          [job.id, message],
        );
      }
    }
  }
  return jobs.length;
}

/**
 * Sends the "your order is ready" push to every device the customer
 * registered, but only while the ticket is still ready and not yet seen:
 * once they open the page or collect the order, re-rings stop.
 */
async function ringTicket(pool: Pool, ticketId: string, pusher: Pusher): Promise<void> {
  const { rows } = await pool.query<{ status: string; number: string; public_token: string; name: string }>(
    `select t.status, t.number, t.public_token, e.name
     from tickets t join establishments e on e.id = t.establishment_id
     where t.id = $1`,
    [ticketId],
  );
  const ticket = rows[0];
  if (!ticket || ticket.status !== "ready") return;

  const { rows: targets } = await pool.query<PushTarget & { id: string }>(
    "select id, endpoint, p256dh, auth from push_subscriptions where ticket_id = $1",
    [ticketId],
  );
  const message: PushMessage = {
    title: `طلبك جاهز: ${ticket.number}`,
    body: `${ticket.name}: تفضّل باستلام طلبك.`,
    url: `/t/${ticket.public_token}`,
    tag: `ticket-${ticketId}`,
  };
  const topic = ticketId.replaceAll("-", ""); // 32 chars, URL-safe

  let failures = 0;
  for (const target of targets) {
    try {
      // External call: no database transaction is open here.
      const outcome = await pusher.send(target, message, topic);
      if (outcome === "gone") await pool.query("delete from push_subscriptions where id = $1", [target.id]);
    } catch {
      failures++;
    }
  }
  if (failures > 0 && failures === targets.length) {
    throw new Error(`push failed for all ${failures} subscription(s)`);
  }
}

/** Clears customer names and notes from tickets older than 30 days, in batches. */
/** Deletes expired API idempotency records and finished rate-limit windows. */
export async function clearExpiredApiRecords(pool: Pool): Promise<number> {
  const idempotency = await pool.query(
    `delete from api_idempotency where created_at < now() - make_interval(hours => $1)`,
    [IDEMPOTENCY_TTL_HOURS],
  );
  const rate = await pool.query(`delete from api_rate where window_start < now() - interval '1 hour'`);
  return (idempotency.rowCount ?? 0) + (rate.rowCount ?? 0);
}

export async function clearOldTicketPii(pool: Pool, batch = 500): Promise<number> {
  const { rowCount } = await pool.query(
    `with old as (
       select id from tickets
       where pii_cleared_at is null and created_at < now() - interval '30 days'
       order by created_at
       limit $1
       for update skip locked
     )
     update tickets t set customer_name = null, note = null, pii_cleared_at = now()
     from old where t.id = old.id`,
    [batch],
  );
  await pool.query(
    `delete from push_subscriptions p using tickets t
     where p.ticket_id = t.id and (t.pii_cleared_at is not null or t.status in ('handed_over', 'cancelled'))`,
  );
  return rowCount ?? 0;
}
