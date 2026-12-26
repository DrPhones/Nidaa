import { getAuth } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { exportEstablishment } from "@/server/export";
import { jsonError } from "@/server/http";

/** Downloads the active establishment's data as JSON. Owners only. */
export async function GET() {
  const auth = await getAuth();
  if (!auth) return jsonError(401, "unauthorized", "Sign in first");
  if (!auth.active || auth.active.role !== "owner") return jsonError(403, "forbidden", "Owners only");
  const data = await exportEstablishment(getPool(), auth.active.establishmentId);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="export-${auth.active.establishmentSlug}-${date}.json"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
