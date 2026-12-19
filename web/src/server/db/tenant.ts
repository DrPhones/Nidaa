import type { Pool, PoolClient } from "pg";
import { z } from "zod";

const establishmentIdSchema = z.uuid();

/**
 * Runs `work` in one transaction scoped to a single establishment.
 *
 * The establishment id MUST come from the authenticated session on the server
 * (the user's membership), never from a request body, query string or header.
 * Row level security then limits every statement in `work` to that
 * establishment, as a second line of defence behind the application checks.
 *
 * The setting is transaction-local (`set_config(..., true)`), so it is gone
 * when the transaction ends and cannot leak to the next user of the pooled
 * connection.
 */
export async function withTenant<T>(
  pool: Pool,
  establishmentId: string,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const id = establishmentIdSchema.parse(establishmentId);
  const client = await pool.connect();
  let brokenConnection: Error | undefined;
  try {
    await client.query("begin");
    await client.query("select set_config('app.establishment_id', $1, true)", [id]);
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
