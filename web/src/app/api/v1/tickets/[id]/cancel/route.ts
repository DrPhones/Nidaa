import { withApiKey } from "@/server/pos-api-http";
import { transitionTicketForKey } from "@/server/pos-api";

/** Cancels the ticket; its number can be used again today. Repeating it is safe. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/tickets/[id]/cancel">) {
  const { id } = await ctx.params;
  return withApiKey(request, ({ pool, principal, baseUrl }) => transitionTicketForKey(pool, principal, id, "cancel", baseUrl));
}
