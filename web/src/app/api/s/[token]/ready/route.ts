import { z } from "zod";
import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { markReadyFromScreen } from "@/server/tickets";

const bodySchema = z.object({ ticketId: z.uuid() });

/** A kitchen screen marks one of its branch's tickets ready. */
export async function POST(request: Request, ctx: RouteContext<"/api/s/[token]/ready">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { token } = await ctx.params;
  const body = bodySchema.safeParse(await readJson(request));
  if (!body.success) return jsonError(400, "invalid_body", "ticketId is required");
  const result = await markReadyFromScreen(getPool(), token, body.data.ticketId);
  if (result.ok) return jsonOk({ status: result.ticket.status, changed: result.changed });
  if (result.reason === "forbidden") return jsonError(403, "forbidden", "This screen cannot mark tickets ready");
  if (result.reason === "not_found") return jsonError(404, "not_found", "Ticket not found");
  return jsonError(409, "invalid_state", "Ticket can no longer be marked ready");
}
