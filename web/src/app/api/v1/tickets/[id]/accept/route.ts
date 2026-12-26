import { withApiKey } from "@/server/pos-api-http";
import { transitionTicketForKey } from "@/server/pos-api";

/** Accepts an online order: it joins the orders being prepared. Repeating it is safe. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/tickets/[id]/accept">) {
  const { id } = await ctx.params;
  return withApiKey(request, ({ pool, principal, baseUrl }) => transitionTicketForKey(pool, principal, id, "accept", baseUrl));
}
