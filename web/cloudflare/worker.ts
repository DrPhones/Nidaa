// The Worker entry: the Next.js app built by OpenNext, plus the background
// job scheduler (Durable Object) and an hourly cron for clean-up.
// The file exists only after `opennextjs-cloudflare build` and has no type declarations, so the
// type error comes and goes with the build: @ts-expect-error would fail whenever it is built.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import openNext from "../.open-next/worker.js";
import { clearOldRatingComments } from "../src/server/ratings";
import { clearExpiredApiRecords, clearOldAuthRecords, clearOldTicketPii, clearOldWebhookDeliveries, clearPublicRecords, eraseLeavingShops } from "../src/server/worker";
import { httpsRedirect } from "../src/server/https-redirect";
import { JOB_SCHEDULER_NAME } from "../src/server/platform";
import type { WorkerEnv } from "./env";
import { JobScheduler, workerPool } from "./job-scheduler";

const app = openNext as ExportedHandler<WorkerEnv>;

/**
 * Hourly: data clean-up (customer names after 30 days, expired API records,
 * old login codes, sessions and jobs, old webhook deliveries and rating
 * comments), then a wake of the scheduler
 * as a safety net in case a wake after some commit was lost.
 */
async function hourly(env: WorkerEnv): Promise<void> {
  const pool = workerPool(env);
  try {
    const cleared = await clearOldTicketPii(pool);
    if (cleared > 0) console.info(`cleared customer data from ${cleared} old tickets`);
    await clearExpiredApiRecords(pool);
    await clearOldAuthRecords(pool);
    await clearOldWebhookDeliveries(pool);
    await clearOldRatingComments(pool);
    await clearPublicRecords(pool);
    const erased = await eraseLeavingShops(pool);
    if (erased > 0) console.info(`erased ${erased} shops whose owners asked 30 days ago`);
  } finally {
    await pool.end();
  }
  await env.JOB_SCHEDULER.get(env.JOB_SCHEDULER.idFromName(JOB_SCHEDULER_NAME)).wake();
}

export default {
  async fetch(request, env, ctx) {
    return httpsRedirect(request) ?? app.fetch!(request, env, ctx);
  },
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(hourly(env));
  },
} satisfies ExportedHandler<WorkerEnv>;

export { JobScheduler };
