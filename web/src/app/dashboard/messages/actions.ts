"use server";

import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { campaignSchema, sendCampaign } from "@/server/campaigns";
import { blockedReason, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";

export async function sendCampaignAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  // Real phones: closed in a demo shop.
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const input = campaignSchema.safeParse({ title: formData.get("title"), body: formData.get("body") });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const result = await sendCampaign(getPool(), auth.active.establishmentId, auth.userId, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "تُرسل الآن." };
  return { message: result.reason === "too_soon" ? "رسالة واحدة في اليوم. أرسل التالية غداً." : "لا يوجد عملاء فعّلوا الرسائل بعد." };
}
