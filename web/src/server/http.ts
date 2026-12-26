import "server-only";

/** Uniform JSON error body: { error: { code, message } }. */
export function jsonError(status: number, code: string, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function jsonOk(body: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/**
 * Browser-facing POST endpoints accept requests only from our own pages: a
 * cross-site Origin is refused (a missing Origin, as from some older clients,
 * is allowed because the capability token in the URL is still required).
 */
export function isCrossSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/**
 * The client's IP behind our reverse proxy, or null when there is none to
 * trust. TRUST_PROXY=1 says a proxy sits in front and sets the header itself.
 * CLIENT_IP_HEADER picks which header that proxy sets: x-forwarded-for (Caddy
 * in the Docker Compose setup overwrites it), x-real-ip (Railway sets it; a
 * client-sent X-Forwarded-For can pass through there, so it must not be read)
 * or cf-connecting-ip (Cloudflare sets it for every request to a Worker).
 */
const CLIENT_IP_HEADERS = ["x-forwarded-for", "x-real-ip", "cf-connecting-ip"] as const;

export function clientIpFrom(get: (name: string) => string | null, env: Record<string, string | undefined>): string | null {
  if (env.TRUST_PROXY !== "1") return null;
  const header = CLIENT_IP_HEADERS.find((h) => h === env.CLIENT_IP_HEADER) ?? "x-forwarded-for";
  const first = get(header)?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

/** Reads a JSON body with a size cap; returns undefined for missing, oversized or invalid JSON. */
export async function readJson(request: Request, maxBytes = 16_384): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > maxBytes || !request.body) return undefined;
  // Read in chunks and stop past the cap, so a chunked body without
  // Content-Length cannot make the server buffer an unbounded payload.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  if (total === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}

/** Absolute base URL for links and QR codes. */
export function appUrl(): string {
  const configured = process.env.APP_URL;
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") throw new Error("APP_URL must be set in production");
  return "http://localhost:3000";
}
