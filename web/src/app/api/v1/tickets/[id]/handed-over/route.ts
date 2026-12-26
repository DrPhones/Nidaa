import { withApiKey } from "@/server/pos-api-http";
import { transitionTicketForKey } from "@/server/pos-api";

/** The customer collected the order. Repeating it is safe. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/tickets/[id]/handed-over">) {
  const { id } = await ctx.params;
  return withApiKey(request, ({ pool, principal, baseUrl }) => transitionTicketForKey(pool, principal, id, "handed_over", baseUrl));
}
