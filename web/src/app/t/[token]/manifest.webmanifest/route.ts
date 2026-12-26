import { getPool } from "@/server/db/pool";
import { jsonError } from "@/server/http";
import { getCustomerTicket } from "@/server/tickets";

/**
 * Per-ticket web app manifest. On iPhone, Web Push works only for a page
 * added to the Home Screen; this makes that shortcut open this ticket.
 */
export async function GET(_request: Request, ctx: RouteContext<"/t/[token]/manifest.webmanifest">) {
  const { token } = await ctx.params;
  const ticket = await getCustomerTicket(getPool(), token);
  if (!ticket) return jsonError(404, "not_found", "Ticket not found");
  return new Response(
    JSON.stringify({
      name: `طلب ${ticket.number} - ${ticket.establishmentName}`,
      short_name: `طلب ${ticket.number}`,
      start_url: `/t/${token}`,
      scope: `/t/${token}`,
      display: "standalone",
      dir: "rtl",
      lang: "ar",
      background_color: "#fafafa",
      theme_color: "#0f766e",
      icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
    }),
    { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" } },
  );
}
