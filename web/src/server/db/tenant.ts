import type { Pool, PoolClient } from "pg";
import { z } from "zod";

const idSchema = z.uuid();

/**
 * Who the database should treat the current transaction as. Both ids MUST come
 * from a verified server-side session, never from a request body, query
 * string or header.
 */
export type DbContext = {
  /** Limits tenant tables to this establishment (row level security). */
  establishmentId?: string;
  /** Lets the user read their own memberships and establishments. */
  userId?: string;
  /** Anonymous visitors: exposes that establishment's published menu only. */
  publicSlug?: string;
};

const slugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/);

/**
 * Runs `work` in one transaction with the given context. Row level security
 * then limits every statement in `work`, as a second line of defence behind
 * the application checks.
 *
 * The settings are transaction-local (`set_config(..., true)`), so they are
 * gone when the transaction ends and cannot leak to the next user of the
 * pooled connection.
 */
export async function withDbContext<T>(
  pool: Pool,
  context: DbContext,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const establishmentId = context.establishmentId === undefined ? "" : idSchema.parse(context.establishmentId);
  const userId = context.userId === undefined ? "" : idSchema.parse(context.userId);
  const publicSlug = context.publicSlug === undefined ? "" : slugSchema.parse(context.publicSlug);
  const client = await pool.connect();
  let brokenConnection: Error | undefined;
  try {
    await client.query("begin");
    await client.query(
      `select set_config('app.establishment_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.public_slug', $3, true)`,
      [establishmentId, userId, publicSlug],
    );
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch (rollbackError) {
      // The connection is in an unknown state: drop it instead of reusing it.
      brokenConnection = rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
    }
    throw error;
  } finally {
    client.release(brokenConnection);
  }
}

/** Runs `work` in one transaction scoped to a single establishment. */
export function withTenant<T>(
  pool: Pool,
  establishmentId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  return withDbContext(pool, { establishmentId }, work);
}

/** True when `error` is a PostgreSQL error with the given SQLSTATE code. */
export function isPgError(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === code;
}
