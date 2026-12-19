import { z } from "zod";
import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { linkTicketToCard } from "@/server/loyalty";

const bodySchema = z.object({ cardToken: z.string().max(40).nullable() });

/** Links this order to the customer's stamp card (creating one when cardToken is null). */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/card">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  const body = bodySchema.safeParse(await readJson(request, 1024));
  if (!body.success) return jsonError(400, "invalid_body", "cardToken must be a card token or null");
  const result = await linkTicketToCard(getPool(), token, body.data.cardToken);
  if (result.ok) {
    const { card } = result;
    return jsonOk({
      cardToken: card.token,
      cardUrl: `/c/${card.establishmentSlug}/${card.token}`,
      stamps: card.stamps,
      pending: card.pending,
      rewardsAvailable: card.rewardsAvailable,
      linked: result.linked,
    });
  }
  if (result.reason === "not_found") return jsonError(404, "not_found", "Ticket not found");
  if (result.reason === "card_not_found") return jsonError(404, "card_not_found", "Card not found");
  return jsonError(409, result.reason, "This order cannot earn a stamp");
}
