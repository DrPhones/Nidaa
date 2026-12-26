import { withApiKey } from "@/server/pos-api-http";
import { getTicketForKey } from "@/server/pos-api";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/tickets/[id]">) {
  const { id } = await ctx.params;
  return withApiKey(request, ({ pool, principal, baseUrl }) => getTicketForKey(pool, principal, id, baseUrl));
}
