import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { placeOrder, placeOrderSchema } from "@/server/orders";
import { visitorOf } from "@/server/visitor";

/** Places an order from the menu page. Sending the same `key` again returns the same order. */
export async function POST(request: Request, ctx: RouteContext<"/api/m/[slug]/orders">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug } = await ctx.params;
  // 50 lines with 40 extras each fit well within this.
  const body = placeOrderSchema.safeParse(await readJson(request, 131_072));
  if (!body.success) return jsonError(400, "invalid", "Invalid order");
  const result = await placeOrder(getPool(), slug, body.data, visitorOf(request));
  if (result.ok) return jsonOk({ token: result.token, number: result.number }, 201);
  if (result.reason === "promo") return jsonOk({ error: { code: "promo", problem: result.problem } }, 409);
  if (result.reason === "price_changed") return jsonOk({ error: { code: "price_changed", total: result.total } }, 409);
  const status = result.reason === "not_found" ? 404 : result.reason === "rate_limited" ? 429 : 409;
  return jsonError(status, result.reason, "The order was not placed");
}
