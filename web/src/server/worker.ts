import type { Pool } from "pg";
import { IDEMPOTENCY_TTL_HOURS } from "./api-keys";
import { UNANSWERED_REASON } from "@/lib/reasons";
import { UNANSWERED_HOURS } from "./orders";
import { clearOldRatingComments } from "./ratings";
import { queueTicketEvent, signWebhook, webhookSecret } from "./webhooks";

export const MAX_JOB_ATTEMPTS = 5;
/**
 * How long a claimed batch stays locked. Jobs and their pushes run side by
 * side, and each push gives up after 10 seconds; on Workers at most 6 outbound
 * requests are open at once, so a batch of 20 orders with a device or two each
 * finishes in about a minute even when every push service is slow. Should a
 * batch outlive its lock anyway, the job is rung twice, and the per-ticket push
 * topic makes the second ring replace the first.
 */
const LOCK_SECONDS = 120;

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string; tag: string };

/** Delivers one Web Push message. "gone" means the subscription no longer exists. */
export interface Pusher {
  send(target: PushTarget, message: PushMessage, topic: string): Promise<"sent" | "gone">;
}

type ClaimedJob = {
  id: string;
  establishment_id: string;
  kind: string;
  ticket_id: string | null;
  campaign_id: string | null;
  card_subscription_ids: string[] | null;
  attempts: number;
};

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
       -- A customer's ring goes before any shop's message to its card holders.
       order by kind = 'ticket_ready_push' desc, run_at
       limit $1
       for update skip locked
     )
     returning j.id, j.establishment_id, j.kind, j.ticket_id, j.campaign_id, j.card_subscription_ids, j.attempts`,
    [limit, LOCK_SECONDS],
  );

  // Side by side: one slow push service must not hold up the other orders' rings.
  await Promise.all(jobs.map((job) => runJob(pool, job, pusher)));
  return jobs.length;
}

async function runJob(pool: Pool, job: ClaimedJob, pusher: Pusher): Promise<void> {
  try {
    if (job.kind === "ticket_ready_push" && job.ticket_id) {
      await ringTicket(pool, job.ticket_id, pusher);
    }
    if (job.kind === "campaign_push" && job.campaign_id) {
      await sendCampaignChunk(pool, job.campaign_id, job.card_subscription_ids ?? [], pusher);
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

  // External calls, all devices at once: no database transaction is open here.
  const results = await Promise.allSettled(
    targets.map(async (target) => {
      const outcome = await pusher.send(target, message, topic);
      if (outcome === "gone") await pool.query("delete from push_subscriptions where id = $1", [target.id]);
      return outcome;
    }),
  );
  const sent = results.filter((r) => r.status === "fulfilled" && r.value === "sent").length;
  // The cashier sees whether the ring reached a phone: when none did, they call the number out (plan D7).
  if (targets.length > 0) {
    await pool.query(
      sent > 0 ? "update tickets set ring_sent_at = now(), ring_failed_at = null where id = $1" : "update tickets set ring_failed_at = now() where id = $1",
      [ticketId],
    );
  }
  const failures = results.filter((r) => r.status === "rejected").length;
  if (failures > 0 && failures === targets.length) {
    throw new Error(`push failed for all ${failures} subscription(s)`);
  }
}

/**
 * Sends a shop's message to one batch of card holders' devices. The batch is
 * never retried as a whole: a device that failed misses this message rather
 * than the others receiving it twice.
 */
async function sendCampaignChunk(pool: Pool, campaignId: string, subscriptionIds: string[], pusher: Pusher): Promise<void> {
  const { rows } = await pool.query<{ title: string; body: string; name: string; slug: string }>(
    "select c.title, c.body, e.name, e.slug from campaigns c join establishments e on e.id = c.establishment_id where c.id = $1",
    [campaignId],
  );
  const campaign = rows[0];
  if (!campaign) return;
  const { rows: targets } = await pool.query<PushTarget & { id: string; token: string }>(
    `select s.id, s.endpoint, s.p256dh, s.auth, l.token from card_subscriptions s join loyalty_cards l on l.id = s.card_id where s.id = any($1::uuid[])`,
    [subscriptionIds],
  );
  const results = await Promise.allSettled(
    targets.map(async (target) => {
      const message: PushMessage = { title: `${campaign.name}: ${campaign.title}`, body: campaign.body, url: `/c/${campaign.slug}/${target.token}`, tag: `shop-${campaignId}` };
      const outcome = await pusher.send(target, message, campaignId.replaceAll("-", ""));
      if (outcome === "gone") await pool.query("delete from card_subscriptions where id = $1", [target.id]);
      return outcome;
    }),
  );
  const sent = results.filter((r) => r.status === "fulfilled" && r.value === "sent").length;
  if (sent > 0) await pool.query("update campaigns set sent = sent + $2 where id = $1", [campaignId, sent]);
}

/** Deletes expired API idempotency records and finished rate-limit windows. */
export async function clearExpiredApiRecords(pool: Pool): Promise<number> {
  const idempotency = await pool.query(
    `delete from api_idempotency where created_at < now() - make_interval(hours => $1)`,
    [IDEMPOTENCY_TTL_HOURS],
  );
  const rate = await pool.query(`delete from api_rate where window_start < now() - interval '1 hour'`);
  return (idempotency.rowCount ?? 0) + (rate.rowCount ?? 0);
}

/** Deletes public request counters after their window and sold-out marks that ended. */
export async function clearPublicRecords(pool: Pool): Promise<void> {
  await pool.query("delete from public_rate where window_start < now() - interval '1 hour'");
  await pool.query("delete from item_sold_out where until < now()");
}

/**
 * Cancels online orders nobody accepted for 12 hours, gives their promo use
 * back and tells the shop's own system. Promo codes are matched inside the
 * same shop: this role sees all of them. `pii_cleared_at is null` lets the
 * query use the index on tickets of the last 30 days.
 */
export async function expireUnansweredOrders(pool: Pool, limit = 200): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string; establishment_id: string; promo_code: string | null }>(
      `update tickets t set status = 'cancelled', cancelled_at = now(), cancel_reason = $2
       where t.id in (select id from tickets where pii_cleared_at is null and status = 'placed' and created_at < now() - make_interval(hours => $3) order by created_at limit $1 for update skip locked)
       returning t.id, t.establishment_id, t.promo_code`,
      [limit, UNANSWERED_REASON, UNANSWERED_HOURS],
    );
    for (const row of rows) {
      if (row.promo_code) await client.query("update promo_codes set uses = greatest(uses - 1, 0) where establishment_id = $1 and code = $2", [row.establishment_id, row.promo_code]);
      await queueTicketEvent(client, row.id, "ticket.cancelled");
    }
    await client.query("commit");
    return rows.length;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Erases shops whose owner asked for it 30 days ago, one per call and at most `limit` in a run. The rule itself lives in the database function. */
export async function eraseLeavingShops(pool: Pool, limit = 5): Promise<number> {
  let erased = 0;
  while (erased < limit) {
    const { rows } = await pool.query<{ n: number }>("select erase_leaving_shops() as n");
    if (rows[0].n === 0) break;
    erased += rows[0].n;
  }
  return erased;
}

/** The hourly clean-up. Each step stands alone: one that fails is logged and the rest still run. */
export async function runHourlyCleanup(pool: Pool): Promise<{ failed: string[] }> {
  const steps: [name: string, run: (pool: Pool) => Promise<unknown>][] = [
    ["old customer details", clearOldTicketPii],
    ["API records", clearExpiredApiRecords],
    ["sign-in records", clearOldAuthRecords],
    ["webhook deliveries", clearOldWebhookDeliveries],
    ["rating comments", clearOldRatingComments],
    ["public counters", clearPublicRecords],
    ["unanswered orders", expireUnansweredOrders],
    ["leaving shops", eraseLeavingShops],
  ];
  const failed: string[] = [];
  for (const [name, run] of steps) {
    try {
      await run(pool);
    } catch (error) {
      failed.push(name);
      console.error(`clean-up failed (${name}):`, error instanceof Error ? error.message : String(error));
    }
  }
  return { failed };
}

/**
 * Deletes sign-in records nobody needs any more: login codes after 2 days (the
 * request limits look back one day), sessions once expired, and finished
 * background jobs after 7 days.
 */
export async function clearOldAuthRecords(pool: Pool): Promise<number> {
  const codes = await pool.query("delete from login_codes where created_at < now() - interval '2 days'");
  const sessions = await pool.query("delete from sessions where expires_at < now()");
  const jobs = await pool.query("delete from jobs where done_at < now() - interval '7 days'");
  return (codes.rowCount ?? 0) + (sessions.rowCount ?? 0) + (jobs.rowCount ?? 0);
}

/**
 * Clears customer names and notes from tickets older than 30 days, in batches,
 * and deletes push subscriptions of closed or cleared tickets.
 */
export async function clearOldTicketPii(pool: Pool, batch = 500): Promise<number> {
  const { rowCount } = await pool.query(
    `with old as (
       select id from tickets
       where pii_cleared_at is null and created_at < now() - interval '30 days'
       order by created_at
       limit $1
       for update skip locked
     )
     update tickets t set customer_name = null, note = null, car_details = null, pii_cleared_at = now()
     from old where t.id = old.id`,
    [batch],
  );
  await pool.query(
    `delete from push_subscriptions p using tickets t
     where p.ticket_id = t.id and (t.pii_cleared_at is not null or t.status in ('handed_over', 'cancelled'))`,
  );
  return rowCount ?? 0;
}

// ---- Webhooks ----

/** Sends one webhook POST. Implementations must not follow redirects. */
export interface WebhookSender {
  post(url: string, body: string, headers: Record<string, string>): Promise<{ status: number }>;
}

export const WEBHOOK_MAX_ATTEMPTS = 8;
/** Wait before attempt 2, 3, … (seconds): about 11 hours in total before giving up. */
export const WEBHOOK_BACKOFF_SECONDS = [30, 120, 600, 1800, 3600, 10800, 21600];
const WEBHOOK_LOCK_SECONDS = 60;

type ClaimedDelivery = {
  id: string;
  endpoint_id: string;
  event_type: string;
  payload: unknown;
  created_at: Date;
  attempts: number;
};

/**
 * Claims due webhook deliveries (FOR UPDATE SKIP LOCKED: parallel workers never
 * send the same row at once), sends them outside any transaction, and records
 * the result. A 2xx answer is a delivery; anything else is retried with
 * backoff, then marked failed. At least once: receivers deduplicate on
 * Nidaa-Event-Id.
 */
export async function deliverDueWebhooks(
  pool: Pool,
  sender: WebhookSender,
  serverKey: Buffer,
  limit = 20,
  nowSeconds = () => Math.floor(Date.now() / 1000),
): Promise<number> {
  const { rows: due } = await pool.query<ClaimedDelivery>(
    `update webhook_deliveries d set locked_until = now() + make_interval(secs => $2), attempts = d.attempts + 1
     where d.id in (
       select id from webhook_deliveries
       where delivered_at is null and failed_at is null and next_attempt_at <= now()
         and (locked_until is null or locked_until < now())
       order by next_attempt_at
       limit $1
       for update skip locked
     )
     returning d.id, d.endpoint_id, d.event_type, d.payload, d.created_at, d.attempts`,
    [limit, WEBHOOK_LOCK_SECONDS],
  );
  if (due.length === 0) return 0;
  const { rows: endpoints } = await pool.query<{ id: string; url: string; secret_version: number; disabled_at: Date | null }>(
    "select id, url, secret_version, disabled_at from webhook_endpoints where id = any($1::uuid[])",
    [[...new Set(due.map((d) => d.endpoint_id))]],
  );
  const byId = new Map(endpoints.map((e) => [e.id, e]));

  await Promise.all(
    due.map(async (delivery) => {
      const endpoint = byId.get(delivery.endpoint_id);
      if (!endpoint || endpoint.disabled_at) {
        await pool.query(
          "update webhook_deliveries set failed_at = now(), locked_until = null, last_error = 'endpoint disabled' where id = $1",
          [delivery.id],
        );
        return;
      }
      const body = JSON.stringify({
        id: delivery.id,
        type: delivery.event_type,
        created_at: delivery.created_at.toISOString(),
        data: delivery.payload,
      });
      const secret = webhookSecret(serverKey, endpoint.id, endpoint.secret_version);
      let status: number | null = null;
      let error: string | null = null;
      try {
        status = (
          await sender.post(endpoint.url, body, {
            "Content-Type": "application/json",
            "User-Agent": "Nidaa-Webhooks/1",
            "Nidaa-Event-Id": delivery.id,
            "Nidaa-Event-Type": delivery.event_type,
            "Nidaa-Signature": signWebhook(secret, nowSeconds(), body),
          })
        ).status;
        if (status < 200 || status >= 300) error = `HTTP ${status}`;
      } catch (e) {
        error = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      }
      if (!error) {
        await pool.query(
          `update webhook_deliveries set delivered_at = now(), locked_until = null, last_status = $2, last_error = null
           where id = $1`,
          [delivery.id, status],
        );
      } else if (delivery.attempts >= WEBHOOK_MAX_ATTEMPTS) {
        await pool.query(
          `update webhook_deliveries set failed_at = now(), locked_until = null, last_status = $2, last_error = $3
           where id = $1`,
          [delivery.id, status, error],
        );
      } else {
        const wait = WEBHOOK_BACKOFF_SECONDS[Math.min(delivery.attempts, WEBHOOK_BACKOFF_SECONDS.length) - 1];
        await pool.query(
          `update webhook_deliveries
           set next_attempt_at = now() + make_interval(secs => $4), locked_until = null, last_status = $2, last_error = $3
           where id = $1`,
          [delivery.id, status, error, wait],
        );
      }
    }),
  );
  return due.length;
}

/** Deletes settled webhook deliveries after 30 days. */
export async function clearOldWebhookDeliveries(pool: Pool): Promise<number> {
  const { rowCount } = await pool.query(
    `delete from webhook_deliveries
     where (delivered_at is not null or failed_at is not null) and created_at < now() - interval '30 days'`,
  );
  return rowCount ?? 0;
}

// ---- Event-driven runner (Cloudflare Workers) ----

/**
 * When the next job (or, with `includeWebhooks`, webhook delivery) can be
 * claimed: a locked row counts from when its lock expires. Null when nothing
 * is pending, so a runner can sleep and let the database scale to zero.
 */
export async function nextDueAt(pool: Pool, includeWebhooks: boolean): Promise<Date | null> {
  const { rows } = await pool.query<{ at: Date | null }>(
    `select least(
       (select min(greatest(run_at, coalesce(locked_until, run_at))) from jobs where done_at is null),
       (select min(greatest(next_attempt_at, coalesce(locked_until, next_attempt_at)))
          from webhook_deliveries
          where $1 and delivered_at is null and failed_at is null)
     ) as at`,
    [includeWebhooks],
  );
  return rows[0]?.at ?? null;
}

export type DueWorkDeps = {
  pusher: Pusher;
  /** Null when WEBHOOK_SECRET_KEY is not set: deliveries are then left pending. */
  webhooks: { sender: WebhookSender; serverKey: Buffer } | null;
};

/**
 * Runs everything that is due now, rings and webhooks side by side (a slow
 * webhook receiver must never delay a ring), then returns when the next item
 * is due. `maxBatches` bounds one run; whatever is left is due immediately.
 */
export async function runDueWork(pool: Pool, deps: DueWorkDeps, maxBatches = 10): Promise<Date | null> {
  const drain = async (batch: () => Promise<number>) => {
    for (let i = 0; i < maxBatches; i++) {
      if ((await batch()) === 0) return;
    }
  };
  const webhooks = deps.webhooks;
  await Promise.all([
    drain(() => processDueJobs(pool, deps.pusher)),
    webhooks ? drain(() => deliverDueWebhooks(pool, webhooks.sender, webhooks.serverKey)) : Promise.resolve(),
  ]);
  return nextDueAt(pool, webhooks !== null);
}
