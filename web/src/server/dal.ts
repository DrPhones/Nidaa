import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { resolveSession, type AuthState, type Membership } from "./auth/sessions";
import { getPool } from "./db/pool";
import { listBranches } from "./establishments";
import { isPlatformAdmin } from "./platform-admin";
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

/**
 * People who run a branch: owners any branch, a branch manager their own.
 * `branchId` is null for an owner; for a manager, every query and action must
 * be limited to it.
 */
export async function requireManager(): Promise<ActiveAuth & { branchId: string | null }> {
  const auth = await requireActive();
  if (auth.active.role === "cashier") redirect("/dashboard");
  return { ...auth, branchId: auth.active.role === "owner" ? null : auth.active.branchId };
}

/** Whether this member may act on `branchId`, for actions that receive a branch from the browser. */
export async function mayUseBranch(auth: ActiveAuth, branchId: string): Promise<boolean> {
  const branches = await listBranches(getPool(), auth.active.establishmentId);
  return branches.some((b) => b.id === branchId) && (auth.active.role === "owner" || auth.active.branchId === branchId);
}

/**
 * Why this shop cannot change anything now, or null. A demo shop is open to
 * everyone, so what reaches outside it (people, keys, uploads) stays off there.
 */
export function blockedReason(auth: ActiveAuth, reachesOutside = false): string | null {
  if (auth.active.suspended) return "حساب المنشأة موقوف. تواصل معنا لإعادة تشغيله.";
  if (reachesOutside && auth.active.isDemo) return "هذا الإجراء مغلق في النسخة التجريبية.";
  return null;
}

/**
 * Someone who came in through a demo shop. Everybody shares those accounts and
 * no e-mail was ever checked, so they may not make a shop or close the account.
 * The address says it even if the membership is gone.
 */
export function isDemoVisitor(auth: AuthState): boolean {
  return auth.email.endsWith(".invalid") || auth.memberships.some((m) => m.isDemo);
}

/** Platform administrators: people who run the whole service, not a shop. */
export async function requirePlatformAdmin(): Promise<AuthState> {
  const auth = await requireUser();
  if (!(await isPlatformAdmin(getPool(), auth.userId))) notFound();
  return auth;
}
