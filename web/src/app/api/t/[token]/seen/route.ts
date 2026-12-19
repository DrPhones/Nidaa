import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk } from "@/server/http";
import { markSeenByCustomer } from "@/server/tickets";

/** The customer's page reports that they saw the "ready" state: stop re-ringing. */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/seen">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  const changed = await markSeenByCustomer(getPool(), token);
  return jsonOk({ changed });
}
