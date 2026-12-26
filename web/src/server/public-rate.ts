import { createHmac } from "node:crypto";
import type { PoolClient } from "pg";

export type PublicAction = "order" | "call" | "card" | "promo" | "demo";

/**
 * How many of each action one visitor may make in one shop per ten minutes.
 * Generous on purpose: everyone in a cafe shares its Wi-Fi address, so the
 * limit stops a script, not a busy evening.
 */
export const PUBLIC_LIMITS: Record<PublicAction, number> = { order: 40, call: 60, card: 30, promo: 60, demo: 30 };

/** A keyed hash of the visitor's address, different in every shop. The address itself is never stored. */
export function visitorKey(secret: Buffer, establishmentId: string, ip: string | null): Buffer {
  return createHmac("sha256", secret).update(`visitor:${establishmentId}:${ip ?? "unknown"}`).digest();
}

/** Counts this request and says whether it is over the limit. Must run inside the establishment's context. */
export async function overPublicLimit(client: PoolClient, establishmentId: string, action: PublicAction, visitor: Buffer): Promise<boolean> {
  const { rows } = await client.query<{ requests: number }>(
    `insert into public_rate (establishment_id, action, visitor, window_start, requests)
     values ($1, $2, $3, date_bin('10 minutes', now(), timestamptz '2026-01-01'), 1)
     on conflict (establishment_id, action, visitor, window_start) do update set requests = public_rate.requests + 1
     returning requests`,
    [establishmentId, action, visitor],
  );
  return rows[0].requests > PUBLIC_LIMITS[action];
}
