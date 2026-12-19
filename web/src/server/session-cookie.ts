import "server-only";
import { cookies, headers } from "next/headers";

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
 * (TRUST_PROXY=1), which overwrites X-Forwarded-For; otherwise the header is
 * attacker-controlled and we return null (per-email limits still apply).
 */
export async function clientIp(): Promise<string | null> {
  if (process.env.TRUST_PROXY !== "1") return null;
  const forwarded = (await headers()).get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first ? first.slice(0, 64) : null;
}
