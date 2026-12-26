import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk } from "@/server/http";
import { createCard } from "@/server/loyalty";
import { visitorOf } from "@/server/visitor";

/** Gives the customer an empty loyalty card from the menu page, before any order. */
export async function POST(request: Request, ctx: RouteContext<"/api/m/[slug]/card">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug } = await ctx.params;
  const result = await createCard(getPool(), slug, visitorOf(request));
  if (result.ok) return jsonOk({ cardToken: result.token, cardUrl: `/c/${slug}/${result.token}` }, 201);
  return jsonError(result.reason === "rate_limited" ? 429 : 404, result.reason, "No card was made");
}
