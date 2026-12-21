import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { withDbContext } from "./db/tenant";

/**
 * A new link for a display screen. Only a hash of a screen's link is stored,
 * so a link cannot be shown again after it is created; instead the owner asks
 * for a new one. The new link replaces the old in the same row (same name,
 * branch and kind), and the old link stops working at once.
 *
 * Same token format and hash as createScreen in tickets.ts: 24 random bytes
 * as base64url (32 characters), stored as SHA-256.
 */
export async function newScreenLink(
  pool: Pool,
  establishmentId: string,
  screenId: string,
): Promise<{ ok: true; token: string } | { ok: false; reason: "not_found" }> {
  const token = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(token).digest();
  const changed = await withDbContext(pool, { establishmentId }, async (client) => {
    const res = await client.query("update screens set token_hash = $2 where id = $1 and revoked_at is null", [
      screenId,
      hash,
    ]);
    return res.rowCount === 1;
  });
  return changed ? { ok: true, token } : { ok: false, reason: "not_found" };
}
