import { getPool } from "@/server/db/pool";
import { jsonError } from "@/server/http";
import { getPublicItemPhoto } from "@/server/menu";

/**
 * A published menu item's photo for the public menu. The bytes were checked to
 * be PNG, JPEG or WebP when uploaded; they are served with that type only,
 * never sniffed, and with a policy that lets nothing in them run. The address
 * carries the photo's version, so it can be cached for good.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/e/[slug]/items/[id]/photo">) {
  const { slug, id } = await ctx.params;
  const photo = await getPublicItemPhoto(getPool(), slug, id);
  if (!photo) return jsonError(404, "not_found", "No photo");
  const versioned = new URL(request.url).searchParams.has("v");
  return new Response(new Uint8Array(photo.data), {
    headers: {
      "Content-Type": photo.mediaType,
      "Content-Length": String(photo.data.length),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": versioned ? "public, max-age=31536000, immutable" : "public, max-age=300",
    },
  });
}
