import "server-only";
import { cookies, headers } from "next/headers";
import { clientIpFrom } from "./http";

const secure = process.env.NODE_ENV === "production";
// __Host- forces Secure, Path=/ and no Domain, so a subdomain cannot plant it.
// Browsers only accept it over HTTPS, hence the plain name in development.
const SESSION_COOKIE = secure ? "__Host-nidaa_session" : "nidaa_session";

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function writeSessionCookie(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
}

/**
 * The client's IP for rate limiting. Only trusted behind our own reverse proxy
 * (TRUST_PROXY=1, see clientIpFrom); otherwise the headers are attacker-controlled
 * and we return null (per-email limits still apply).
 */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return clientIpFrom((name) => h.get(name), process.env);
}
