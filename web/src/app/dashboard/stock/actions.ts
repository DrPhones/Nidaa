"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { blockedReason, mayUseBranch, requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { setBranchSoldOut } from "@/server/menu-options";

const schema = z.object({ itemId: z.uuid(), branchId: z.uuid(), soldOut: z.boolean() });

/** Any member of the branch may say an item ran out: they are the ones who see it. Returns a message when it was not saved. */
export async function setStockAction(raw: z.infer<typeof schema>): Promise<string | null> {
  const auth = await requireActive();
  const blocked = blockedReason(auth);
  if (blocked) return blocked;
  const input = schema.safeParse(raw);
  if (!input.success || !(await mayUseBranch(auth, input.data.branchId))) return "لا تملك صلاحية على هذا الفرع";
  const saved = await setBranchSoldOut(getPool(), auth.active.establishmentId, input.data.branchId, input.data.itemId, input.data.soldOut);
  refresh();
  return saved ? null : "الصنف غير موجود";
}
