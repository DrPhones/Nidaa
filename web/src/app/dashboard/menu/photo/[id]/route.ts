import { getAuth } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { jsonError } from "@/server/http";
import { getItemPhoto } from "@/server/menu";

/**
 * An item's photo for the owner's own pages, drafts included. Private: only a
 * signed-in owner gets it, and only for their own establishment.
 */
export async function GET(_request: Request, ctx: RouteContext<"/dashboard/menu/photo/[id]">) {
  const auth = await getAuth();
  if (!auth?.active || auth.active.role !== "owner") return jsonError(401, "unauthorized", "Sign in as the owner");
  const { id } = await ctx.params;
  const photo = await getItemPhoto(getPool(), auth.active.establishmentId, id);
  if (!photo) return jsonError(404, "not_found", "No photo");
  return new Response(new Uint8Array(photo.data), {
    headers: {
      "Content-Type": photo.mediaType,
      "Content-Length": String(photo.data.length),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=300",
    },
  });
}
