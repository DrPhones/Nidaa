import type { JobScheduler } from "./job-scheduler";

/** Bindings and settings of the Worker (wrangler.jsonc, plus secrets set with `wrangler secret put`). */
export interface WorkerEnv {
  /** Hyperdrive in front of PostgreSQL, as the app role (nidaa_app): used by the web app. */
  HYPERDRIVE: Hyperdrive;
  /** Hyperdrive as the worker role (nidaa_worker): background jobs only. */
  HYPERDRIVE_WORKER: Hyperdrive;
  JOB_SCHEDULER: DurableObjectNamespace<JobScheduler>;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  WEBHOOK_SECRET_KEY?: string;
}
