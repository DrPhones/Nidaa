"use server";

import { refresh } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { MAX_LOGO_BYTES, brandColorSchema, menuStyleSchema, removeLogo, setBrandColor, setLogo, setMenuStyle, setTagline, taglineSchema } from "@/server/branding";
import { blockedReason, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";

export async function setBrandColorAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  if (formData.get("useDefault") === "1") {
    await setBrandColor(getPool(), auth.active.establishmentId, null);
    refresh();
    return { ok: true, message: "رجع اللون الافتراضي" };
  }
  const color = brandColorSchema.safeParse(formData.get("color"));
  if (!color.success) return { message: color.error.issues[0]?.message ?? "لون غير صحيح" };
  await setBrandColor(getPool(), auth.active.establishmentId, color.data);
  refresh();
  return { ok: true, message: "حُفظ اللون" };
}

export async function uploadLogoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { message: "اختر صورة الشعار" };
  if (file.size > MAX_LOGO_BYTES) return { message: "الشعار كبير. استخدم صورة أصغر." };
  const result = await setLogo(getPool(), auth.active.establishmentId, Buffer.from(await file.arrayBuffer()));
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ الشعار" };
  return { message: result.reason === "too_big" ? "الشعار كبير. استخدم صورة أصغر." : "الملف ليس صورة PNG أو JPEG أو WebP." };
}

export async function removeLogoAction(): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  await removeLogo(getPool(), auth.active.establishmentId);
  refresh();
  return { ok: true, message: "حُذف الشعار" };
}

/** The line under the shop's name on its customer pages; saving it empty removes it. */
export async function setTaglineAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const tagline = taglineSchema.safeParse(formData.get("tagline") ?? "");
  if (!tagline.success) return { message: tagline.error.issues[0]?.message ?? "عبارة غير صحيحة" };
  await setTagline(getPool(), auth.active.establishmentId, tagline.data);
  refresh();
  return { ok: true, message: tagline.data === "" ? "حُذفت العبارة" : "حُفظت العبارة" };
}

/** How the menu page looks: a layout and a light or dark look, both from fixed lists. */
export async function setMenuStyleAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const style = menuStyleSchema.safeParse({ layout: formData.get("layout"), theme: formData.get("theme") });
  if (!style.success) return { message: "اختر شكلاً ومظهراً من القائمة" };
  await setMenuStyle(getPool(), auth.active.establishmentId, style.data);
  refresh();
  return { ok: true, message: "حُفظ شكل المنيو" };
}
