import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk } from "@/server/http";
import { markArrived } from "@/server/orders";

/** The customer of a car order is outside the branch. */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/arrived">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  return jsonOk({ arrived: await markArrived(getPool(), token) });
}
