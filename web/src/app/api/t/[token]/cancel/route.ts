import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk } from "@/server/http";
import { cancelPlacedOrder } from "@/server/orders";

/** The customer cancels an online order the shop has not accepted yet. */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/cancel">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  return (await cancelPlacedOrder(getPool(), token)) ? jsonOk({ cancelled: true }) : jsonError(409, "too_late", "The order can no longer be cancelled");
}
