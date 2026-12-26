import { withApiKey } from "@/server/pos-api-http";
import { transitionTicketForKey } from "@/server/pos-api";

/** Marks the ticket ready: the customer's phone rings (never for test keys). Repeating it is safe. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/tickets/[id]/ready">) {
  const { id } = await ctx.params;
  return withApiKey(request, ({ pool, principal, baseUrl }) => transitionTicketForKey(pool, principal, id, "ready", baseUrl));
}
