"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { addBranch, addStaff, branchInputSchema, MAX_BRANCHES, MAX_MEMBERS, removeStaff, staffInputSchema, updateBranch } from "@/server/staff";

export async function addStaffAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const input = staffInputSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
    branchId: formData.get("branchId"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const result = await addStaff(getPool(), auth.active.establishmentId, input.data, auth.userId);
  refresh();
  if (result.ok) return { ok: true, message: `أُضيف ${input.data.email}. يدخل برمز يصله على هذا البريد.` };
  const messages = {
    already_member: "هذا البريد عضو في المنشأة مسبقاً",
    branch_not_found: "الفرع غير موجود",
    too_many: `الحد ${MAX_MEMBERS} عضواً`,
  } as const;
  return { message: messages[result.reason] };
}

export async function removeStaffAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = z.uuid().safeParse(formData.get("userId"));
  if (!id.success) return { message: "عضو غير معروف" };
  const ok = await removeStaff(getPool(), auth.active.establishmentId, id.data, auth.userId);
  refresh();
  return ok ? { ok: true } : { message: "لا يمكن إزالة هذا العضو" };
}

export async function saveBranchAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const input = branchInputSchema.safeParse({
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    dayStartsAt: formData.get("dayStartsAt"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const branchId = formData.get("branchId");
  const result =
    typeof branchId === "string" && branchId
      ? z.uuid().safeParse(branchId).success
        ? await updateBranch(getPool(), auth.active.establishmentId, branchId, input.data)
        : ({ ok: false, reason: "not_found" } as const)
      : await addBranch(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ الفرع" };
  const messages = {
    bad_timezone: "المنطقة الزمنية غير معروفة",
    too_many: `الحد ${MAX_BRANCHES} فرعاً`,
    not_found: "الفرع غير موجود",
  } as const;
  return { message: messages[result.reason] };
}
