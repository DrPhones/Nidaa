"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { ORDER_TYPES } from "@/lib/business-kind";
import { integerField } from "@/lib/digits";
import { parseHours } from "@/lib/hours";
import { orderingInputSchema, saveHours, saveOrdering } from "@/server/branch-settings";
import { blockedReason, mayUseBranch, requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";

const gone: ActionState = { message: "لا تملك صلاحية على هذا الفرع" };

export async function saveOrderingAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const branchId = z.uuid().safeParse(formData.get("branchId"));
  if (!branchId.success || !(await mayUseBranch(auth, branchId.data))) return gone;
  const input = orderingInputSchema.safeParse({
    enabled: formData.get("enabled") === "on",
    types: ORDER_TYPES.filter((t) => formData.getAll("types").includes(t)),
    autoAccept: formData.get("autoAccept") === "on",
    prepMinutes: integerField(formData.get("prepMinutes")) ?? "",
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const saved = await saveOrdering(getPool(), auth.active.establishmentId, branchId.data, input.data);
  refresh();
  return saved ? { ok: true, message: "حُفظ" } : gone;
}

export async function saveHoursAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const branchId = z.uuid().safeParse(formData.get("branchId"));
  if (!branchId.success || !(await mayUseBranch(auth, branchId.data))) return gone;
  let hours = null;
  if (formData.get("mode") !== "always") {
    hours = parseHours(
      Array.from({ length: 7 }, (_unused, day) =>
        formData.get(`open-${day}`) === "on" ? { open: formData.get(`from-${day}`), close: formData.get(`to-${day}`) } : null,
      ),
    );
    if (!hours) return { message: "اكتب وقت الفتح والإغلاق لكل يوم مفتوح" };
    if (hours.every((d) => d === null)) return { message: "كل الأيام مغلقة. لإيقاف الطلب من الجوال أطفئه من الأعلى." };
  }
  const saved = await saveHours(getPool(), auth.active.establishmentId, branchId.data, hours);
  refresh();
  return saved ? { ok: true, message: "حُفظت الأوقات" } : gone;
}
