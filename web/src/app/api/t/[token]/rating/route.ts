import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { ratingInputSchema, submitRating } from "@/server/ratings";

/** The customer rates their collected order (once). */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/rating">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  const input = ratingInputSchema.safeParse(await readJson(request, 4096));
  if (!input.success) return jsonError(400, "invalid_rating", "Stars 1 to 5 and an optional note up to 1000 characters");
  const result = await submitRating(getPool(), token, input.data);
  if (result.ok) return jsonOk({ googleReviewUrl: result.googleReviewUrl }, 201);
  if (result.reason === "not_found") return jsonError(404, "not_found", "Ticket not found");
  if (result.reason === "expired") return jsonError(410, "expired", "Rating window has closed");
  return jsonError(409, result.reason, result.reason === "already_rated" ? "Already rated" : "Order not collected yet");
}
