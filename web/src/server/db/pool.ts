import { Pool } from "pg";
import { cache } from "react";
import { onWorkers, workersContext } from "../platform";

// One pool per server process. Next.js dev reloads modules, so the pool is kept
// on globalThis to avoid opening a new set of connections on every reload.
const globalForDb = globalThis as typeof globalThis & { nidaaPool?: Pool };

/**
 * On Cloudflare Workers a connection cannot be shared between requests, so each
 * request gets its own pool through Hyperdrive (which does the real pooling),
 * and every connection is closed after one use. `cache` keeps one pool per
 * request while rendering server components.
 */
const requestPool = cache(() => {
  const pool = new Pool({
    connectionString: workersContext().env.HYPERDRIVE.connectionString,
    maxUses: 1,
    max: 5,
    connectionTimeoutMillis: 5_000,
  });
  // After a connection is closed (one use), the Workers socket reports the close
  // as an error. Without a listener the pool would rethrow it as an unhandled
  // rejection; anything else is still logged.
  pool.on("error", (error) => {
    if (error.message !== "This socket has been closed.") console.error("postgres client error:", error.message);
  });
  return pool;
});

/**
 * The runtime pool, connected as the non-owner app role. Tenant data must only
 * be read or written through `withTenant`. Statement and idle-in-transaction
 * timeouts are also set on the role itself (db/bootstrap.sql), so they hold on
 * Workers, where connection options do not reach PostgreSQL through Hyperdrive.
 */
export function getPool(): Pool {
  if (onWorkers()) return requestPool();
  if (globalForDb.nidaaPool) return globalForDb.nidaaPool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 15_000,
    application_name: "nidaa-web",
  });
  // An idle client can lose its connection (DB restart, network). Without a
  // listener that error would crash the process; the pool replaces the client.
  pool.on("error", (error) => {
    console.error("postgres idle client error:", error.message);
  });

  globalForDb.nidaaPool = pool;
  return pool;
}
