import "server-only";
import { loadAuthSecret } from "./auth/login-codes";
import { clientIpFrom } from "./http";
import { visitorKey } from "./public-rate";

/** Identifies the sender of a public request to one shop, for rate limits only. */
export function visitorOf(request: Request): (establishmentId: string) => Buffer {
  const secret = loadAuthSecret(process.env.AUTH_SECRET);
  const ip = clientIpFrom((name) => request.headers.get(name), process.env);
  return (establishmentId) => visitorKey(secret, establishmentId, ip);
}
