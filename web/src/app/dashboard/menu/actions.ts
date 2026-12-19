"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { requireOwner } from "@/server/dal";
import { ClaudeMenuExtractor } from "@/server/claude-menu-extractor";
import { getPool } from "@/server/db/pool";
import {
  MAX_IMAGE_BYTES,
  MAX_IMPORTS_PER_DAY,
  MenuImportError,
  detectImageType,
  importMenuFromImage,
} from "@/server/menu-import";
import {
  createItem,
  createSection,
  deleteItem,
  deleteSection,
  itemInputSchema,
  sectionInputSchema,
  setItemPublished,
  setItemSoldOut,
  updateItem,
  updateSection,
} from "@/server/menu";

const idSchema = z.uuid();

function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "بيانات غير صحيحة";
}

function readItem(formData: FormData) {
  return itemInputSchema.safeParse({
    sectionId: formData.get("sectionId"),
    nameAr: formData.get("nameAr"),
    nameEn: formData.get("nameEn"),
    descriptionAr: formData.get("descriptionAr"),
    descriptionEn: formData.get("descriptionEn"),
    price: formData.get("price"),
    calories: formData.get("calories") ?? "",
    allergens: formData.getAll("allergens"),
  });
}

// Every action re-checks the session and role: rendering the form only for
// owners is not a security boundary. The establishment always comes from the
// session; the form only names which row to act on.

export async function createSectionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const input = sectionInputSchema.safeParse({ nameAr: formData.get("nameAr"), nameEn: formData.get("nameEn") });
  if (!input.success) return { message: firstError(input.error) };
  await createSection(getPool(), auth.active.establishmentId, input.data);
  refresh();
  return { ok: true };
}

export async function updateSectionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("sectionId"));
  const input = sectionInputSchema.safeParse({ nameAr: formData.get("nameAr"), nameEn: formData.get("nameEn") });
  if (!id.success) return { message: "قسم غير معروف" };
  if (!input.success) return { message: firstError(input.error) };
  const ok = await updateSection(getPool(), auth.active.establishmentId, id.data, input.data);
  refresh();
  return ok ? { ok: true, message: "حُفظ" } : { message: "القسم غير موجود" };
}

export async function deleteSectionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("sectionId"));
  if (!id.success) return { message: "قسم غير معروف" };
  const result = await deleteSection(getPool(), auth.active.establishmentId, id.data);
  refresh();
  if (result.ok) return { ok: true };
  return { message: result.reason === "has_items" ? "احذف أصناف القسم أو انقلها أولاً" : "القسم غير موجود" };
}

export async function createItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const input = readItem(formData);
  if (!input.success) return { message: firstError(input.error) };
  const result = await createItem(getPool(), auth.active.establishmentId, input.data);
  refresh();
  return result.ok ? { ok: true, message: "أُضيف الصنف كمسودة" } : { message: "القسم غير موجود" };
}

export async function updateItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("itemId"));
  const input = readItem(formData);
  if (!id.success) return { message: "صنف غير معروف" };
  if (!input.success) return { message: firstError(input.error) };
  const result = await updateItem(getPool(), auth.active.establishmentId, id.data, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ" };
  return { message: result.reason === "section_not_found" ? "القسم غير موجود" : "الصنف غير موجود" };
}

export async function deleteItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  const ok = await deleteItem(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "الصنف غير موجود" };
}

export async function togglePublishedAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  const publish = formData.get("publish") === "1";
  const result = await setItemPublished(getPool(), auth.active.establishmentId, id.data, publish);
  refresh();
  if (result.ok) return { ok: true };
  return { message: result.reason === "price_needs_review" ? "راجع السعر واحفظ الصنف قبل نشره" : "الصنف غير موجود" };
}

export async function toggleSoldOutAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  const ok = await setItemSoldOut(getPool(), auth.active.establishmentId, id.data, formData.get("soldOut") === "1");
  refresh();
  return ok ? { ok: true } : { message: "الصنف غير موجود" };
}

const IMPORT_MESSAGES: Record<string, string> = {
  daily_limit: `وصلت إلى حد ${MAX_IMPORTS_PER_DAY} استيرادات في اليوم. حاول غداً.`,
  not_configured: "خدمة الاستيراد غير مفعّلة على الخادم بعد.",
  refused: "تعذّر قراءة هذه الصورة. جرّب صورة أخرى للمنيو.",
  unreadable: "لم نجد أصنافاً واضحة في الصورة. صوّر المنيو بوضوح أكثر.",
  too_long: "المنيو طويل على صورة واحدة. صوّر كل صفحة على حدة.",
  too_many_items: "عدد الأصناف كبير جداً. صوّر كل صفحة على حدة.",
  busy: "الخدمة مشغولة الآن. حاول بعد دقيقة.",
  unavailable: "الخدمة غير متاحة الآن. حاول بعد قليل.",
  invalid_image: "تعذّر قراءة الصورة. جرّب صورة JPEG أو PNG أوضح.",
};

export async function importMenuAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { message: "اختر صورة المنيو" };
  if (file.size > MAX_IMAGE_BYTES) return { message: "الصورة كبيرة. صغّرها أو صوّر جزءاً من المنيو." };
  const data = Buffer.from(await file.arrayBuffer());
  const mediaType = detectImageType(data);
  if (!mediaType) return { message: "الملف ليس صورة JPEG أو PNG أو WebP." };

  let extractor: ClaudeMenuExtractor;
  try {
    extractor = new ClaudeMenuExtractor();
  } catch (error) {
    if (error instanceof MenuImportError) return { message: IMPORT_MESSAGES[error.code] };
    throw error;
  }

  const result = await importMenuFromImage(
    getPool(),
    { establishmentId: auth.active.establishmentId, userId: auth.userId },
    { data, mediaType },
    extractor,
  );
  refresh();
  if (!result.ok) return { message: IMPORT_MESSAGES[result.reason] };
  return {
    ok: true,
    message: `أُضيف ${result.items} صنفاً في ${result.sections} قسم كمسودات. راجع الأسعار ثم انشر.`,
  };
}
