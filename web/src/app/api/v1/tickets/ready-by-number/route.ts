import { jsonBody, withApiKey } from "@/server/pos-api-http";
import { readyByNumberForKey } from "@/server/pos-api";

/** Marks today's ticket with this order number ready, for a POS that only knows its own number. */
export async function POST(request: Request) {
  return withApiKey(request, async ({ pool, principal, baseUrl }) => {
    const body = await jsonBody(request);
    if (!body.ok) return body.result;
    return readyByNumberForKey(pool, principal, body.body, baseUrl);
  });
}
