import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { addPushSubscription, pushSubscriptionSchema } from "@/server/tickets";

/** Registers this device for the "order ready" push of one ticket. */
export async function POST(request: Request, ctx: RouteContext<"/api/t/[token]/subscribe">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  const body = pushSubscriptionSchema.safeParse(await readJson(request));
  if (!body.success) return jsonError(400, "invalid_subscription", "Invalid push subscription");
  const result = await addPushSubscription(getPool(), token, body.data);
  if (result.ok) return jsonOk({ ok: true }, 201);
  if (result.reason === "not_found") return jsonError(404, "not_found", "Ticket not found");
  if (result.reason === "too_many") return jsonError(429, "too_many_devices", "Too many devices for this ticket");
  return jsonError(409, "closed", "This order is already closed");
}
