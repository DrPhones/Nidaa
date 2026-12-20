import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Where the server runs. Node (`next start`, tests, the `npm run worker`
 * process) and Cloudflare Workers differ in two ways that matter here:
 * database connections cannot outlive a request on Workers, and there is no
 * always-on process to poll for background jobs.
 */
export function onWorkers(): boolean {
  // workerd sets this user agent; Node reports "Node.js/<version>".
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

/** Name of the single Durable Object that runs background jobs (see cloudflare/job-scheduler.ts). */
export const JOB_SCHEDULER_NAME = "jobs";

type SchedulerStub = { wake(): Promise<void> };
type SchedulerNamespace = { idFromName(name: string): unknown; get(id: unknown): SchedulerStub };

/** The Worker bindings the web app uses (declared in wrangler.jsonc). */
export type WebBindings = {
  /** Hyperdrive in front of PostgreSQL, connected as the app role (nidaa_app). */
  HYPERDRIVE: { connectionString: string };
  JOB_SCHEDULER: SchedulerNamespace;
};

export function workersContext(): { env: WebBindings; waitUntil: (work: Promise<unknown>) => void } {
  const { env, ctx } = getCloudflareContext();
  const bindings = env as unknown as Partial<WebBindings>;
  if (typeof bindings.HYPERDRIVE?.connectionString !== "string") throw new Error("HYPERDRIVE binding is missing");
  if (!bindings.JOB_SCHEDULER) throw new Error("JOB_SCHEDULER binding is missing");
  return { env: bindings as WebBindings, waitUntil: (work) => ctx.waitUntil(work) };
}

/**
 * Tells the background job runner that new jobs or webhook deliveries were
 * committed, so the first ring goes out now rather than at the next check.
 * On Node this is not needed: `npm run worker` polls the database every second.
 */
export function wakeBackgroundWork(): void {
  if (!onWorkers()) return;
  const { env, waitUntil } = workersContext();
  const wake = () => env.JOB_SCHEDULER.get(env.JOB_SCHEDULER.idFromName(JOB_SCHEDULER_NAME)).wake();
  waitUntil(
    // A stub can break after a failed call, so a retry takes a fresh one. If
    // both fail, the hourly cron (cloudflare/worker.ts) still runs the jobs.
    wake()
      .catch(() => wake())
      .catch((error: unknown) => {
        console.error("could not wake the job scheduler:", error instanceof Error ? error.message : String(error));
      }),
  );
}
