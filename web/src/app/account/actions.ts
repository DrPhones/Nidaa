"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { isDemoVisitor, requireUser } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { clearSessionCookie } from "@/server/session-cookie";
import { closeAccount, leaveShop } from "@/server/staff";

export async function leaveShopAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireUser();
  const id = z.uuid().safeParse(formData.get("establishmentId"));
  const membership = id.success && auth.memberships.find((m) => m.establishmentId === id.data);
  if (!membership) return { message: "لست عضواً في هذه المنشأة" };
  if (membership.isDemo) return { message: "هذا الإجراء مغلق في النسخة التجريبية." };
  const left = await leaveShop(getPool(), membership.establishmentId, auth.userId);
  refresh();
  return left ? { ok: true } : { message: "أنت المالك الوحيد. انقل الملكية أو احذف المنشأة من إعداداتها أولاً." };
}

export async function closeAccountAction(): Promise<ActionState> {
  const auth = await requireUser();
  if (isDemoVisitor(auth)) return { message: "هذا الإجراء مغلق في النسخة التجريبية." };
  if (!(await closeAccount(getPool(), auth.userId))) return { message: "اخرج من كل المنشآت أولاً." };
  await clearSessionCookie();
  redirect("/");
}
