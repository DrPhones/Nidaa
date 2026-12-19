import { Pool } from "pg";

// One pool per server process. Next.js dev reloads modules, so the pool is kept
// on globalThis to avoid opening a new set of connections on every reload.
const globalForDb = globalThis as typeof globalThis & { nidaaPool?: Pool };

/**
 * The runtime pool, connected as the non-owner app role (DATABASE_URL).
 * Tenant data must only be read or written through `withTenant`.
 */
export function getPool(): Pool {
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
