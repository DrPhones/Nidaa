"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { appUrl } from "@/server/http";
import { createScreen, revokeScreen } from "@/server/tickets";

const screenSchema = z.object({
  branchId: z.uuid(),
  kind: z.enum(["kitchen", "waiting", "counter"]),
  name: z.string().trim().min(1, "اكتب اسماً للشاشة").max(60),
});

export type CreateScreenState = ActionState & { link?: string };

export async function createScreenAction(_: CreateScreenState, formData: FormData): Promise<CreateScreenState> {
  const auth = await requireOwner();
  const input = screenSchema.safeParse({
    branchId: formData.get("branchId"),
    kind: formData.get("kind"),
    name: formData.get("name"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const result = await createScreen(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (!result.ok) return { message: "الفرع غير موجود" };
  // The link is shown once: only its hash is stored.
  return { ok: true, link: `${appUrl()}/s/${result.token}` };
}

export async function revokeScreenAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = z.uuid().safeParse(formData.get("screenId"));
  if (!id.success) return { message: "شاشة غير معروفة" };
  const ok = await revokeScreen(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "الشاشة غير موجودة" };
}
