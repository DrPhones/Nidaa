import { z } from "zod";
import { getPool } from "@/server/db/pool";
import { isCrossSite, jsonError, jsonOk, readJson } from "@/server/http";
import { callService } from "@/server/tables";
import { visitorOf } from "@/server/visitor";

const bodySchema = z.object({ code: z.string().max(20), kind: z.enum(["waiter", "bill"]) });

/** A customer at a table calls the staff or asks for the bill. */
export async function POST(request: Request, ctx: RouteContext<"/api/m/[slug]/call">) {
  if (isCrossSite(request)) return jsonError(403, "forbidden", "Cross-site request refused");
  const { slug } = await ctx.params;
  const body = bodySchema.safeParse(await readJson(request, 1024));
  if (!body.success) return jsonError(400, "invalid", "Invalid call");
  const result = await callService(getPool(), slug, body.data.code, body.data.kind, visitorOf(request));
  if (result === "ok") return jsonOk({ ok: true }, 201);
  return result === "rate_limited" ? jsonError(429, result, "Too many calls") : jsonError(404, "bad_table", "No such table");
}
