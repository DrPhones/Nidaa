import { getPool } from "@/server/db/pool";

export const dynamic = "force-dynamic";

/** For an uptime check: 200 when the app and its database answer. Says nothing else about the system. */
export async function GET() {
  try {
    await getPool().query("select 1");
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("health check failed:", error instanceof Error ? error.message : String(error));
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
