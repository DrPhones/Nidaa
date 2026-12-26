import { openApiDocument } from "@/server/openapi";

/** Public description of the POS API (no key needed to read it). */
export async function GET() {
  return Response.json(openApiDocument, { headers: { "Cache-Control": "public, max-age=3600" } });
}
