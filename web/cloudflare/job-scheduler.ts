import { DurableObject } from "cloudflare:workers";
import { Pool } from "pg";
import { FetchWebhookSender } from "../src/server/fetch-webhook-sender";
import { WebPusher } from "../src/server/web-pusher";
import { loadWebhookKey } from "../src/server/webhooks";
import { runDueWork } from "../src/server/worker";
import type { WorkerEnv } from "./env";

/** Never schedule the next run sooner than this, so a stuck item cannot spin. */
const MIN_GAP_MS = 1000;

export function workerPool(env: WorkerEnv): Pool {
  const pool = new Pool({ connectionString: env.HYPERDRIVE_WORKER.connectionString, max: 4, connectionTimeoutMillis: 5_000 });
  // As in src/server/db/pool.ts: a closed Workers socket reports an error that must not go unhandled.
  pool.on("error", (error) => {
    if (error.message !== "This socket has been closed.") console.error("postgres client error:", error.message);
  });
  return pool;
}

/**
 * Runs background jobs (rings, re-rings) and webhook deliveries on Cloudflare,
 * where there is no always-on process. There is one instance. The web app
 * calls `wake()` after committing new work; the alarm then runs everything
 * due and sets itself for the next due item, or not at all when nothing is
 * pending, so the database is left idle and can scale to zero.
 *
 * Alarms run at least once and are retried by the platform when `alarm()`
 * throws; claiming rows with FOR UPDATE SKIP LOCKED keeps a repeated or
 * overlapping run from sending the same item twice at once.
 */
export class JobScheduler extends DurableObject<WorkerEnv> {
  async wake(): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    const now = Date.now();
    if (current === null || current > now) await this.ctx.storage.setAlarm(now);
  }

  async alarm(): Promise<void> {
    const env = this.env;
    const serverKey = loadWebhookKey(env.WEBHOOK_SECRET_KEY);
    const pool = workerPool(env);
    try {
      const next = await runDueWork(pool, {
        pusher: new WebPusher({
          VAPID_PUBLIC_KEY: env.VAPID_PUBLIC_KEY,
          VAPID_PRIVATE_KEY: env.VAPID_PRIVATE_KEY,
          VAPID_SUBJECT: env.VAPID_SUBJECT,
        }),
        webhooks: serverKey ? { sender: new FetchWebhookSender(), serverKey } : null,
      });
      if (next === null) return;
      const at = Math.max(next.getTime(), Date.now() + MIN_GAP_MS);
      // A wake() during this run may already have set an earlier alarm: keep it.
      const pending = await this.ctx.storage.getAlarm();
      if (pending === null || at < pending) await this.ctx.storage.setAlarm(at);
    } finally {
      await pool.end();
    }
  }
}
