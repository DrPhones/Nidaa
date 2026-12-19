import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk } from "@/server/http";
import { markComing } from "@/server/tickets";

/** The customer taps "on my way" after the ready ring; staff see it on the tickets list. */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/coming">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  const coming = await markComing(getPool(), token);
  return jsonOk({ coming });
}
