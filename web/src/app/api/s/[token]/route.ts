import { getPool } from "@/server/db/pool";
import { jsonError, jsonOk } from "@/server/http";
import { toPublicScreenView } from "@/server/screen-public";
import { getScreenView } from "@/server/tickets";

/** What a kitchen or waiting-area screen shows, polled every couple of seconds. */
export async function GET(_request: Request, ctx: RouteContext<"/api/s/[token]">) {
  const { token } = await ctx.params;
  const view = await getScreenView(getPool(), token);
  if (!view) return jsonError(404, "not_found", "Screen not found or revoked");
  return jsonOk(await toPublicScreenView(view));
}
