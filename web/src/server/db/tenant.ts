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
  /**
   * Resolves one row by an unguessable token before the establishment is
   * known (customer ticket link, display screen, API key). Call `enterTenant`
   * with the establishment id read from that row to continue.
   */
  /**
   * Platform administration: opens plans, subscriptions and the list of shops.
   * The database also checks that `userId` is a platform administrator, so
   * setting this for anyone else opens nothing.
   */
  platform?: boolean;
  lookup?: { ticketToken?: string; screenTokenHash?: Buffer; apiKeyHash?: Buffer };
};

const ticketTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

function hashHex(value: Buffer | undefined): string {
  if (value === undefined) return "";
  if (value.length !== 32) throw new Error("lookup hash must be 32 bytes");
  return value.toString("hex");
}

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
/** Actions to run once the current `withDbContext` transaction has committed. */
const commitActions = new WeakMap<PoolClient, Set<() => void>>();

/**
 * Runs `action` after the surrounding `withDbContext` transaction commits, and
 * never if it rolls back. Use it to start work that must see the committed
 * rows, such as waking the background job runner. Throws when `client` is not
 * inside `withDbContext`, so a missed hook cannot go unnoticed.
 */
export function afterCommit(client: PoolClient, action: () => void): void {
  const actions = commitActions.get(client);
  if (!actions) throw new Error("afterCommit must be called inside withDbContext");
  actions.add(action);
}

export async function withDbContext<T>(
  pool: Pool,
  context: DbContext,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const establishmentId = context.establishmentId === undefined ? "" : idSchema.parse(context.establishmentId);
  const userId = context.userId === undefined ? "" : idSchema.parse(context.userId);
  const publicSlug = context.publicSlug === undefined ? "" : slugSchema.parse(context.publicSlug);
  const ticketToken =
    context.lookup?.ticketToken === undefined ? "" : ticketTokenSchema.parse(context.lookup.ticketToken);
  const screenHash = hashHex(context.lookup?.screenTokenHash);
  const apiKeyHash = hashHex(context.lookup?.apiKeyHash);
  const client = await pool.connect();
  let brokenConnection: Error | undefined;
  const actions = new Set<() => void>();
  commitActions.set(client, actions);
  try {
    await client.query("begin");
    await client.query(
      `select set_config('app.establishment_id', $1, true),
              set_config('app.user_id', $2, true),
              set_config('app.public_slug', $3, true),
              set_config('app.lookup_ticket_token', $4, true),
              set_config('app.lookup_screen_token_hash', $5, true),
              set_config('app.lookup_api_key_hash', $6, true),
              set_config('app.platform', $7, true)`,
      [establishmentId, userId, publicSlug, ticketToken, screenHash, apiKeyHash, context.platform ? "1" : ""],
    );
    const result = await work(client);
    await client.query("commit");
    commitActions.delete(client);
    for (const action of actions) {
      try {
        action();
      } catch (error) {
        // The transaction is committed; a failed follow-up must not turn it into an error.
        console.error("after-commit action failed:", error instanceof Error ? error.message : String(error));
      }
    }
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
    commitActions.delete(client);
    client.release(brokenConnection);
  }
}

/**
 * Inside a `lookup` transaction: switches to the establishment read from the
 * looked-up row (never from the request) for the rest of the transaction.
 */
export async function enterTenant(client: PoolClient, establishmentId: string): Promise<void> {
  await client.query("select set_config('app.establishment_id', $1, true)", [idSchema.parse(establishmentId)]);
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
