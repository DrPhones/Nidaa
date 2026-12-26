import { z } from "zod";
import { subscribeCard, unsubscribeCard } from "@/server/campaigns";
import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { pushSubscriptionSchema } from "@/server/tickets";

/** The card holder turns the shop's messages on for this device. */
export async function POST(request: Request, ctx: RouteContext<"/api/c/[slug]/[token]/messages">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug, token } = await ctx.params;
  const body = pushSubscriptionSchema.safeParse(await readJson(request));
  if (!body.success) return jsonError(400, "invalid_subscription", "Invalid push subscription");
  const result = await subscribeCard(getPool(), slug, token, body.data);
  if (result === "ok") return jsonOk({ on: true }, 201);
  return result === "too_many" ? jsonError(429, "too_many_devices", "Too many devices for this card") : jsonError(404, "not_found", "Card not found");
}

/** … and off again. */
export async function DELETE(request: Request, ctx: RouteContext<"/api/c/[slug]/[token]/messages">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug, token } = await ctx.params;
  const body = z.object({ endpoint: z.string().max(1000) }).safeParse(await readJson(request));
  if (!body.success) return jsonError(400, "invalid", "endpoint is required");
  return (await unsubscribeCard(getPool(), slug, token, body.data.endpoint)) ? jsonOk({ on: false }) : jsonError(404, "not_found", "Card not found");
}
