import { z } from "zod";
import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { checkPromo } from "@/server/orders";
import { visitorOf } from "@/server/visitor";

const bodySchema = z.object({ code: z.string().trim().min(1).max(20), subtotal: z.number().int().min(0).max(100_000_000) });

/** What a promo code takes off this cart, before the order is sent. */
export async function POST(request: Request, ctx: RouteContext<"/api/m/[slug]/promo">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug } = await ctx.params;
  const body = bodySchema.safeParse(await readJson(request, 1024));
  if (!body.success) return jsonError(400, "unknown", "Invalid code");
  const result = await checkPromo(getPool(), slug, body.data.code, body.data.subtotal, visitorOf(request));
  if (result.ok) return jsonOk({ discount: result.discount });
  return jsonError(result.problem === "rate_limited" ? 429 : 409, result.problem, "This code cannot be used");
}
