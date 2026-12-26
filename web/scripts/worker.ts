import { Pool } from "pg";
import { WebPusher } from "../src/server/web-pusher";
import { clearOldRatingComments } from "../src/server/ratings";
import { HttpsWebhookSender } from "../src/server/webhook-sender";
import { loadWebhookKey } from "../src/server/webhooks";
import {
  clearExpiredApiRecords,
  clearOldAuthRecords,
  clearOldTicketPii,
  clearOldWebhookDeliveries,
  clearPublicRecords,
  deliverDueWebhooks,
  eraseLeavingShops,
  processDueJobs,
} from "../src/server/worker";

// Usage: WORKER_DATABASE_URL=postgres://nidaa_worker:...@host/nidaa VAPID_*=... npm run worker
const connectionString = process.env.WORKER_DATABASE_URL;
if (!connectionString) throw new Error("WORKER_DATABASE_URL is not set (worker role)");

const pool = new Pool({ connectionString, max: 4, statement_timeout: 10_000, application_name: "nidaa-worker" });
pool.on("error", (error) => console.error("postgres idle client error:", error.message));
const pusher = new WebPusher();

let stopping = false;
process.on("SIGTERM", () => (stopping = true));
process.on("SIGINT", () => (stopping = true));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function pushLoop(): Promise<void> {
  let lastCleanup = 0;
  while (!stopping) {
    try {
      const handled = await processDueJobs(pool, pusher);
      if (Date.now() - lastCleanup > 60 * 60 * 1000) {
        const cleared = await clearOldTicketPii(pool);
        if (cleared > 0) console.info(`cleared customer data from ${cleared} old tickets`);
        await clearExpiredApiRecords(pool);
        await clearOldAuthRecords(pool);
        await clearOldWebhookDeliveries(pool);
        await clearOldRatingComments(pool);
        await clearPublicRecords(pool);
        const erased = await eraseLeavingShops(pool);
        if (erased > 0) console.info(`erased ${erased} shops whose owners asked 30 days ago`);
        lastCleanup = Date.now();
      }
      // Poll fast while there is work, otherwise once a second.
      if (handled === 0) await sleep(1000);
    } catch (error) {
      console.error("worker loop error:", error instanceof Error ? error.message : error);
      await sleep(5000);
    }
  }
}

/** Separate from the push loop: a slow webhook receiver must never delay a customer's ring. */
async function webhookLoop(): Promise<void> {
  const serverKey = loadWebhookKey(process.env.WEBHOOK_SECRET_KEY);
  if (!serverKey) {
    console.warn("WEBHOOK_SECRET_KEY is not set (32+ characters): webhooks are not delivered");
    return;
  }
  const sender = new HttpsWebhookSender();
  while (!stopping) {
    try {
      const sent = await deliverDueWebhooks(pool, sender, serverKey);
      if (sent === 0) await sleep(1000);
    } catch (error) {
      console.error("webhook loop error:", error instanceof Error ? error.message : error);
      await sleep(5000);
    }
  }
}

async function main(): Promise<void> {
  await Promise.all([pushLoop(), webhookLoop()]);
  await pool.end();
}

main().catch((error: unknown) => {
  console.error("worker crashed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
