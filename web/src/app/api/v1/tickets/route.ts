import { idempotencyKey, jsonBody, withApiKey } from "@/server/pos-api-http";
import { createTicketForKey } from "@/server/pos-api";

/** Creates a ticket. Send an Idempotency-Key header so a retry never creates a second one. */
export async function POST(request: Request) {
  return withApiKey(request, async ({ pool, principal, baseUrl }) => {
    const key = idempotencyKey(request);
    if (!key.ok) return key.result;
    const body = await jsonBody(request);
    if (!body.ok) return body.result;
    return createTicketForKey(pool, principal, body.body, key.key, baseUrl);
  });
}
