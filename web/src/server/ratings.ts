import type { Pool } from "pg";
import { z } from "zod";
import { withDbContext } from "./db/tenant";
import { RATING_WINDOW_DAYS, withTicketToken, type TicketStatus } from "./tickets";

export const ratingInputSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type RatingInput = z.infer<typeof ratingInputSchema>;

export type SubmitRatingResult =
  | { ok: true; googleReviewUrl: string | null }
  | { ok: false; reason: "not_found" | "not_collected" | "expired" | "already_rated" };

/**
 * A customer rates their own order, reached through its unguessable link.
 * Only after the order was handed over, within the rating window, and once:
 * the unique ticket_id decides between two submissions sent at the same time.
 * Every customer gets the Google review link afterwards, whatever the stars.
 */
export async function submitRating(pool: Pool, token: string, input: RatingInput): Promise<SubmitRatingResult> {
  const result = await withTicketToken(pool, token, async (client, ticket): Promise<SubmitRatingResult> => {
    const { rows } = await client.query<{ status: TicketStatus; in_window: boolean; google_review_url: string | null }>(
      `select t.status, coalesce(t.handed_over_at > now() - make_interval(days => $2), false) as in_window,
              e.google_review_url
       from tickets t join establishments e on e.id = t.establishment_id where t.id = $1`,
      [ticket.id, RATING_WINDOW_DAYS],
    );
    const row = rows[0];
    if (row.status !== "handed_over") return { ok: false, reason: "not_collected" };
    if (!row.in_window) return { ok: false, reason: "expired" };
    const inserted = await client.query(
      `insert into ratings (establishment_id, ticket_id, stars, comment) values ($1, $2, $3, $4)
       on conflict (ticket_id) do nothing`,
      [ticket.establishmentId, ticket.id, input.stars, input.comment],
    );
    if (inserted.rowCount !== 1) return { ok: false, reason: "already_rated" };
    return { ok: true, googleReviewUrl: row.google_review_url };
  });
  return result ?? { ok: false, reason: "not_found" };
}

export type OwnerRating = {
  stars: number;
  comment: string | null;
  createdAt: Date;
  number: string;
  branchName: string;
};

/** The owner's latest ratings with their private notes (test tickets excluded). */
export async function listRecentRatings(pool: Pool, establishmentId: string, limit = 50, branchId?: string): Promise<OwnerRating[]> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ stars: number; comment: string | null; created_at: Date; number: string; b_name: string }>(
      `select r.stars, r.comment, r.created_at, t.number, b.name as b_name
       from ratings r join tickets t on t.id = r.ticket_id join branches b on b.id = t.branch_id
       where not t.is_test and ($2::uuid is null or t.branch_id = $2)
       order by r.created_at desc limit $1`,
      [limit, branchId ?? null],
    );
    return rows.map((r) => ({ stars: r.stars, comment: r.comment, createdAt: r.created_at, number: r.number, branchName: r.b_name }));
  });
}

export const googleReviewUrlSchema = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https:\/\/\S+$/.test(v), "يجب أن يبدأ الرابط بـ https://");

export async function setGoogleReviewUrl(pool: Pool, establishmentId: string, url: string | null): Promise<void> {
  await withDbContext(pool, { establishmentId }, (client) =>
    client.query("update establishments set google_review_url = $2 where id = $1", [establishmentId, url]),
  );
}

export async function getGoogleReviewUrl(pool: Pool, establishmentId: string): Promise<string | null> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ url: string | null }>(
      "select google_review_url as url from establishments where id = $1",
      [establishmentId],
    );
    return rows[0]?.url ?? null;
  });
}

/** Clears private rating notes older than 90 days. Runs as the worker role. */
export async function clearOldRatingComments(pool: Pool): Promise<number> {
  const { rowCount } = await pool.query(
    "update ratings set comment = null where comment is not null and created_at < now() - interval '90 days'",
  );
  return rowCount ?? 0;
}
