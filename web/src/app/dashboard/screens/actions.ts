"use server";

import QRCode from "qrcode";
import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { blockedReason, mayUseBranch, requireManager, type ActiveAuth } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { appUrl } from "@/server/http";
import { newScreenLink } from "@/server/screen-links";
import { createScreen, listScreens, revokeScreen } from "@/server/tickets";

const screenSchema = z.object({
  branchId: z.uuid(),
  kind: z.enum(["kitchen", "waiting", "counter"]),
  name: z.string().trim().min(1, "اكتب اسماً للشاشة").max(60),
});

export type ScreenLinkState = ActionState & { link?: string; qrDataUrl?: string };
export type CreateScreenState = ScreenLinkState & { name?: string; screenId?: string };

async function mayUseScreen(auth: ActiveAuth, screenId: string): Promise<boolean> {
  const screen = (await listScreens(getPool(), auth.active.establishmentId)).find((s) => s.id === screenId);
  return !!screen && (await mayUseBranch(auth, screen.branchId));
}

/** The screen's address and a QR code of it, so the screen device can open it by scanning. */
async function screenLink(token: string) {
  const link = `${appUrl()}/s/${token}`;
  const qrDataUrl = await QRCode.toDataURL(link, { margin: 1, width: 320, errorCorrectionLevel: "M" });
  return { link, qrDataUrl };
}

export async function createScreenAction(_: CreateScreenState, formData: FormData): Promise<CreateScreenState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = screenSchema.safeParse({
    branchId: formData.get("branchId"),
    kind: formData.get("kind"),
    name: formData.get("name"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  if (!(await mayUseBranch(auth, input.data.branchId))) return { message: "لا تملك صلاحية على هذا الفرع" };
  const result = await createScreen(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (!result.ok) return { message: "الفرع غير موجود" };
  // The link is shown once: only its hash is stored. A lost link is replaced with newScreenLinkAction.
  return { ok: true, name: input.data.name, screenId: result.id, ...(await screenLink(result.token)) };
}

/** A new link for a screen whose link was lost or leaked; the old link stops working. */
export async function newScreenLinkAction(_: ScreenLinkState, formData: FormData): Promise<ScreenLinkState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = z.uuid().safeParse(formData.get("screenId"));
  if (!id.success || !(await mayUseScreen(auth, id.data))) return { message: "الشاشة غير موجودة" };
  const result = await newScreenLink(getPool(), auth.active.establishmentId, id.data);
  if (!result.ok) return { message: "الشاشة غير موجودة" };
  return { ok: true, message: "الرابط القديم توقف. افتح الرابط الجديد على جهاز الشاشة.", ...(await screenLink(result.token)) };
}

export async function revokeScreenAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const id = z.uuid().safeParse(formData.get("screenId"));
  if (!id.success || !(await mayUseScreen(auth, id.data))) return { message: "الشاشة غير موجودة" };
  const ok = await revokeScreen(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "الشاشة غير موجودة" };
}
