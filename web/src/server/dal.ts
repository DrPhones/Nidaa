import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { resolveSession, type AuthState, type Membership } from "./auth/sessions";
import { getPool } from "./db/pool";
import { readSessionToken } from "./session-cookie";

/** The signed-in user, or null. Memoized per render pass. */
export const getAuth = cache(async (): Promise<AuthState | null> => {
  // Read the cookie first: it marks the render as request-time, so the build
  // never tries to open a database connection while prerendering.
  const token = await readSessionToken();
  return resolveSession(getPool(), token);
});

export async function requireUser(): Promise<AuthState> {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  return auth;
}

export type ActiveAuth = AuthState & { active: Membership };

/** A signed-in user working in an establishment they belong to. */
export async function requireActive(): Promise<ActiveAuth> {
  const auth = await requireUser();
  if (!auth.active) redirect("/onboarding");
  return { ...auth, active: auth.active };
}

/** Owners manage the establishment: menu, branches, staff. */
export async function requireOwner(): Promise<ActiveAuth> {
  const auth = await requireActive();
  if (auth.active.role !== "owner") redirect("/dashboard");
  return auth;
}
