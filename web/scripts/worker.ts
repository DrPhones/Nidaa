import { Pool } from "pg";
import { WebPusher } from "../src/server/web-pusher";
import { clearExpiredApiRecords, clearOldTicketPii, processDueJobs } from "../src/server/worker";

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

async function main(): Promise<void> {
  let lastCleanup = 0;
  while (!stopping) {
    try {
      const handled = await processDueJobs(pool, pusher);
      if (Date.now() - lastCleanup > 60 * 60 * 1000) {
        const cleared = await clearOldTicketPii(pool);
        if (cleared > 0) console.info(`cleared customer data from ${cleared} old tickets`);
        await clearExpiredApiRecords(pool);
        lastCleanup = Date.now();
      }
      // Poll fast while there is work, otherwise once a second.
      if (handled === 0) await sleep(1000);
    } catch (error) {
      console.error("worker loop error:", error instanceof Error ? error.message : error);
      await sleep(5000);
    }
  }
  await pool.end();
}

main().catch((error: unknown) => {
  console.error("worker crashed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
