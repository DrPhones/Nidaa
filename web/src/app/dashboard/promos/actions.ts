"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { decimalField, integerField } from "@/lib/digits";
import { blockedReason, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { MAX_PROMOS, createPromo, deletePromo, promoInputSchema, setPromoActive } from "@/server/promos";

export async function createPromoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = promoInputSchema.safeParse({
    code: formData.get("code"),
    kind: formData.get("kind"),
    value: decimalField(formData.get("value")),
    minTotal: decimalField(formData.get("minTotal")),
    maxDiscount: decimalField(formData.get("maxDiscount")),
    endsOn: formData.get("endsOn"),
    maxUses: integerField(formData.get("maxUses")),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const result = await createPromo(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (result.ok) return { ok: true, message: `الكود ${input.data.code} يعمل الآن.` };
  return { message: { duplicate: "هذا الكود موجود", too_many: `الحد ${MAX_PROMOS} كوداً. احذف كوداً قديماً أولاً.`, past: "تاريخ الانتهاء مضى" }[result.reason] };
}

export async function togglePromoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { message: "كود غير معروف" };
  const done = await setPromoActive(getPool(), auth.active.establishmentId, id.data, formData.get("active") === "1");
  refresh();
  return done ? { ok: true } : { message: "الكود غير موجود" };
}

export async function deletePromoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { message: "كود غير معروف" };
  const done = await deletePromo(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return done ? { ok: true } : { message: "الكود غير موجود" };
}
