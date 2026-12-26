import "server-only";
import { randomUUID } from "node:crypto";
import { API_RATE_LIMIT_PER_MINUTE, authenticateApiKey, type ApiPrincipal } from "./api-keys";
import { getPool } from "./db/pool";
import { appUrl, readJson } from "./http";
import { apiError, idempotencyKeySchema, type ApiResult } from "./pos-api";

const NO_STORE = { "Cache-Control": "no-store" };

function respond(result: ApiResult, headers: Record<string, string> = {}): Response {
  return Response.json(result.body, {
    status: result.status,
    headers: { ...NO_STORE, ...headers, ...(result.replayed ? { "Idempotent-Replayed": "true" } : {}) },
  });
}

/** One message for every bad key, so a caller cannot learn whether a key exists. */
const UNAUTHORIZED = apiError(401, "unauthorized", "Missing or invalid API key");

export type ApiContext = {
  principal: ApiPrincipal;
  pool: ReturnType<typeof getPool>;
  baseUrl: string;
};

/**
 * Wraps a /api/v1 handler: Bearer authentication, the per-key rate limit and
 * a uniform error body. An unexpected failure returns a generic 500 with a
 * request id that matches the server log; no internals reach the caller.
 */
export async function withApiKey(request: Request, handler: (ctx: ApiContext) => Promise<ApiResult>): Promise<Response> {
  const requestId = randomUUID();
  try {
    const pool = getPool();
    const auth = await authenticateApiKey(pool, request.headers.get("authorization"));
    if (!auth.ok && auth.reason === "unauthorized") {
      return respond(UNAUTHORIZED, { "WWW-Authenticate": 'Bearer realm="nidaa"' });
    }
    if (!auth.ok) {
      return respond(apiError(429, "rate_limited", `Too many requests. Retry after ${auth.retryAfterSeconds} seconds`), {
        "Retry-After": String(auth.retryAfterSeconds),
        "RateLimit-Limit": String(API_RATE_LIMIT_PER_MINUTE),
        "RateLimit-Remaining": "0",
        "RateLimit-Reset": String(auth.retryAfterSeconds),
      });
    }
    const result = await handler({ principal: auth.principal, pool, baseUrl: appUrl() });
    return respond(result, {
      "RateLimit-Limit": String(API_RATE_LIMIT_PER_MINUTE),
      "RateLimit-Remaining": String(Math.max(0, auth.remaining)),
      "RateLimit-Reset": String(auth.resetSeconds),
    });
  } catch (error) {
    // Log the failure without the request body or headers (they may hold the key).
    console.error(`api ${request.method} ${new URL(request.url).pathname} failed [${requestId}]:`, error instanceof Error ? error.message : error);
    return respond(apiError(500, "internal_error", `Unexpected error. Request id: ${requestId}`));
  }
}

/** Reads the JSON body; a missing, oversized or malformed body is a 400, never a 500. */
export async function jsonBody(request: Request): Promise<{ ok: true; body: unknown } | { ok: false; result: ApiResult }> {
  const body = await readJson(request);
  if (body === undefined) {
    return {
      ok: false,
      result: apiError(400, "invalid_json", "The body must be valid JSON of at most 16 KB", [
        { field: "body", message: "Invalid or missing JSON" },
      ]),
    };
  }
  return { ok: true, body };
}

/** The optional Idempotency-Key header, validated. */
export function idempotencyKey(request: Request): { ok: true; key: string | null } | { ok: false; result: ApiResult } {
  const raw = request.headers.get("idempotency-key");
  if (raw === null) return { ok: true, key: null };
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      result: apiError(400, "invalid_request", "Invalid Idempotency-Key header", [
        { field: "Idempotency-Key", message: "1 to 200 visible ASCII characters" },
      ]),
    };
  }
  return { ok: true, key: parsed.data };
}
