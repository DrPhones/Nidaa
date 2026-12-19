import { getPublicLogo } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { jsonError } from "@/server/http";

/**
 * The shop's logo for its customer pages. The bytes were checked to be PNG,
 * JPEG or WebP when uploaded; they are served with that type only, never
 * sniffed, and with a policy that lets nothing in them run.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/e/[slug]/logo">) {
  const { slug } = await ctx.params;
  const logo = await getPublicLogo(getPool(), slug);
  if (!logo) return jsonError(404, "not_found", "No logo");
  return new Response(new Uint8Array(logo.data), {
    headers: {
      "Content-Type": logo.mediaType,
      "Content-Length": String(logo.data.length),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "public, max-age=300",
    },
  });
}
