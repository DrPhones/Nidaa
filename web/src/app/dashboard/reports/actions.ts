"use server";

import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { blockedReason, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { googleReviewUrlSchema, setGoogleReviewUrl } from "@/server/ratings";

export async function setGoogleReviewUrlAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const url = googleReviewUrlSchema.safeParse(formData.get("url") ?? "");
  if (!url.success) return { message: url.error.issues[0]?.message ?? "رابط غير صالح" };
  await setGoogleReviewUrl(getPool(), auth.active.establishmentId, url.data);
  refresh();
  return { ok: true, message: url.data ? "حُفظ الرابط" : "أُزيل الرابط" };
}
