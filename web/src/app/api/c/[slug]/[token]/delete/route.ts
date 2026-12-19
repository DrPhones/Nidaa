import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk } from "@/server/http";
import { deleteCard } from "@/server/loyalty";

/** The customer deletes their stamp card and its history. */
export async function POST(request: Request, ctx: RouteContext<"/api/c/[slug]/[token]/delete">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug, token } = await ctx.params;
  const deleted = await deleteCard(getPool(), slug, token);
  return deleted ? jsonOk({ deleted: true }) : jsonError(404, "not_found", "Card not found");
}
