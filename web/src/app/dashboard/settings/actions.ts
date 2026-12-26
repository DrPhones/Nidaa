"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { blockedReason, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { setDeletionRequested, shopSettingsSchema, updateShop } from "@/server/establishments";
import { transferOwnership } from "@/server/staff";

export async function saveShopAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const input = shopSettingsSchema.safeParse({ name: formData.get("name"), kind: formData.get("kind") });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  await updateShop(getPool(), auth.active.establishmentId, auth.userId, input.data);
  refresh();
  return { ok: true, message: "حُفظ" };
}

export async function transferOwnershipAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const userId = z.uuid().safeParse(formData.get("userId"));
  if (!userId.success) return { message: "اختر عضواً من الفريق" };
  const leave = formData.get("leave") === "on";
  const done = await transferOwnership(getPool(), auth.active.establishmentId, userId.data, auth.userId, leave);
  if (!done) return { message: "هذا العضو غير موجود في الفريق" };
  if (leave) redirect("/dashboard");
  refresh();
  return { ok: true, message: "صار مالكاً مثلك." };
}

/** Typing the shop's name is the check: this hides it from customers at once. */
export async function requestDeletionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  if (String(formData.get("name") ?? "").trim() !== auth.active.establishmentName.trim()) return { message: "الاسم لا يطابق اسم المنشأة" };
  await setDeletionRequested(getPool(), auth.active.establishmentId, auth.userId, true);
  refresh();
  return { ok: true };
}

export async function cancelDeletionAction(): Promise<ActionState> {
  const auth = await requireOwner();
  await setDeletionRequested(getPool(), auth.active.establishmentId, auth.userId, false);
  refresh();
  return { ok: true, message: "أُلغي طلب الحذف، والمنشأة تعمل كما كانت." };
}
