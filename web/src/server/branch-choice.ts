import "server-only";
import type { ActiveAuth } from "./dal";
import { getPool } from "./db/pool";
import { listBranches, type Branch } from "./establishments";

/**
 * The branches this member may open, and the one this page is about: the one in
 * the address when it is theirs, else their first. The address is only a wish.
 */
export async function chooseBranch(auth: ActiveAuth, wanted: string | string[] | undefined): Promise<{ allowed: Branch[]; current: Branch | null }> {
  const all = await listBranches(getPool(), auth.active.establishmentId);
  const allowed = auth.active.role === "owner" ? all : all.filter((b) => b.id === auth.active.branchId);
  return { allowed, current: allowed.find((b) => b.id === wanted) ?? allowed[0] ?? null };
}
