import { getPool } from "@/server/db/pool";
import { jsonError, jsonOk } from "@/server/http";
import { getCustomerTicket } from "@/server/tickets";

/** The customer's ticket status, polled by their page. */
export async function GET(_request: Request, ctx: RouteContext<"/api/t/[token]">) {
  const { token } = await ctx.params;
  const ticket = await getCustomerTicket(getPool(), token);
  if (!ticket) return jsonError(404, "not_found", "Ticket not found");
  return jsonOk({
    number: ticket.number,
    status: ticket.status,
    coming: ticket.coming,
    canRate: ticket.canRate,
    rated: ticket.rated,
    googleReviewUrl: ticket.googleReviewUrl,
  });
}
