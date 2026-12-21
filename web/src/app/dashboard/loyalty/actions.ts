"use server";

import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { integerField } from "@/lib/digits";
import { requireActive, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { cardCodeSchema, findCardByCode, programSchema, redeemReward, saveProgram, type StaffCard } from "@/server/loyalty";

export async function saveProgramAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const input = programSchema.safeParse({
    stampsRequired: formData.get("stampsRequired"),
    reward: formData.get("reward"),
    active: formData.get("active") === "on",
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  await saveProgram(getPool(), auth.active.establishmentId, input.data);
  refresh();
  return { ok: true, message: "حُفظ البرنامج" };
}

export type LookupState = ActionState & { card?: StaffCard };

export async function lookupCardAction(_: LookupState, formData: FormData): Promise<LookupState> {
  const auth = await requireActive();
  // Digits typed on an Arabic keyboard («٢٣٤٥») and spaces are accepted.
  const code = cardCodeSchema.safeParse(integerField(formData.get("code")) ?? "");
  if (!code.success) return { message: code.error.issues[0]?.message ?? "رمز غير صحيح" };
  const card = await findCardByCode(getPool(), auth.active.establishmentId, code.data);
  return card ? { ok: true, card } : { message: "لا توجد بطاقة بهذا الرمز" };
}

export async function redeemAction(_: LookupState, formData: FormData): Promise<LookupState> {
  const auth = await requireActive();
  const code = cardCodeSchema.safeParse(formData.get("code") ?? "");
  if (!code.success) return { message: "رمز غير صحيح" };
  const result = await redeemReward(getPool(), auth.active.establishmentId, code.data, auth.userId);
  refresh();
  const card = (await findCardByCode(getPool(), auth.active.establishmentId, code.data)) ?? undefined;
  if (result.ok) return { ok: true, card, message: `صُرفت المكافأة: ${result.reward}` };
  const messages = {
    card_not_found: "لا توجد بطاقة بهذا الرمز",
    no_program: "برنامج الأختام متوقف",
    not_enough_stamps: "الأختام لا تكفي للمكافأة",
  } as const;
  return { card, message: messages[result.reason] };
}
