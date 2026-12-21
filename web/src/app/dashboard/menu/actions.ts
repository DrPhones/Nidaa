"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { requireOwner } from "@/server/dal";
import { ClaudeMenuExtractor } from "@/server/claude-menu-extractor";
import { getPool } from "@/server/db/pool";
import { ITEMS, SECTIONS, arabicCount, arabicNoun } from "@/lib/arabic-count";
import { decimalField, integerField } from "@/lib/digits";
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  MAX_IMPORTS_PER_DAY,
  MAX_TOTAL_IMAGE_BYTES,
  MenuImportError,
  detectImageType,
  importMenuFromImages,
  type MenuImage,
} from "@/server/menu-import";
import {
  MAX_ADDONS_PER_ITEM,
  MAX_SIZES_PER_ITEM,
  addOption,
  createItem,
  createSection,
  deleteItem,
  deleteOption,
  deleteSection,
  itemInputSchema,
  optionInputSchema,
  publishAllDrafts,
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
    // Typed on an Arabic keyboard: «١٨» or «٢٥٫٥٠» become 18 and 25.50 before validation.
    price: decimalField(formData.get("price")),
    calories: integerField(formData.get("calories")) ?? "",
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
  const result = await updateItem(getPool(), auth.active.establishmentId, id.data, input.data, auth.userId);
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

export async function addOptionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const input = optionInputSchema.safeParse({
    itemId: formData.get("itemId"),
    kind: formData.get("kind"),
    nameAr: formData.get("nameAr"),
    nameEn: formData.get("nameEn") ?? "",
    price: decimalField(formData.get("price")),
  });
  if (!input.success) return { message: firstError(input.error) };
  const result = await addOption(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "أُضيف" };
  if (result.reason === "too_many") {
    return { message: `الحد ${MAX_SIZES_PER_ITEM} أحجام و${MAX_ADDONS_PER_ITEM} إضافة لكل صنف.` };
  }
  return { message: result.reason === "duplicate" ? "هذا الاسم موجود لهذا الصنف" : "الصنف غير موجود" };
}

export async function deleteOptionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("optionId"));
  if (!id.success) return { message: "خيار غير معروف" };
  const ok = await deleteOption(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "الخيار غير موجود" };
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

/** Publishes every draft whose price does not need review; those stay drafts. */
export async function publishAllAction(): Promise<ActionState> {
  const auth = await requireOwner();
  const result = await publishAllDrafts(getPool(), auth.active.establishmentId);
  refresh();
  if (result.published === 0 && result.leftNeedingReview === 0) return { ok: true, message: "لا مسودات للنشر." };
  const published = result.published > 0 ? `نُشر ${arabicCount(result.published, ITEMS)}. ` : "";
  const left =
    result.leftNeedingReview > 0
      ? `بقي في المسودات ${arabicCount(result.leftNeedingReview, ITEMS)} بسعر يحتاج مراجعتك: افتح «تعديل» واحفظ السعر ثم انشر.`
      : "";
  return { ok: true, message: `${published}${left}`.trim() };
}

export async function toggleSoldOutAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  const ok = await setItemSoldOut(getPool(), auth.active.establishmentId, id.data, formData.get("soldOut") === "1");
  refresh();
  return ok ? { ok: true } : { message: "الصنف غير موجود" };
}

/** «في قسم واحد»، «في قسمين»، «في 3 أقسام» (after «في»). */
function inSections(n: number): string {
  if (n === 1) return "قسم واحد";
  if (n === 2) return "قسمين";
  return `${n} ${arabicNoun(n, SECTIONS)}`;
}

const IMPORT_MESSAGES: Record<string, string> = {
  daily_limit: `وصلت إلى حد ${MAX_IMPORTS_PER_DAY} استيرادات في اليوم. حاول غداً.`,
  not_configured: "خدمة الاستيراد غير مفعّلة على الخادم بعد.",
  refused: "تعذّر قراءة هذه الصورة. جرّب صورة أخرى للمنيو.",
  unreadable: "لم نجد أصنافاً واضحة في الصورة. صوّر المنيو بوضوح أكثر.",
  too_long: "المنيو طويل على استيراد واحد. استورد صفحاته على دفعتين.",
  too_many_items: "عدد الأصناف كبير جداً. استورد صفحات المنيو على دفعتين.",
  busy: "الخدمة مشغولة الآن. حاول بعد دقيقة.",
  unavailable: "الخدمة غير متاحة الآن. حاول بعد قليل.",
  invalid_image: "تعذّر قراءة الصورة. جرّب صورة JPEG أو PNG أوضح.",
};

export async function importMenuAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const files = formData.getAll("photo").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { message: "اختر صورة المنيو" };
  if (files.length > MAX_IMAGES) return { message: `حتى ${MAX_IMAGES} صور في الاستيراد الواحد.` };
  if (files.some((f) => f.size > MAX_IMAGE_BYTES) || files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_IMAGE_BYTES) {
    return { message: "الصور كبيرة. صغّرها أو صوّر أجزاء أقل من المنيو." };
  }
  const images: MenuImage[] = [];
  for (const file of files) {
    const data = Buffer.from(await file.arrayBuffer());
    const mediaType = detectImageType(data);
    if (!mediaType) return { message: "أحد الملفات ليس صورة JPEG أو PNG أو WebP." };
    images.push({ data, mediaType });
  }

  let extractor: ClaudeMenuExtractor;
  try {
    extractor = new ClaudeMenuExtractor();
  } catch (error) {
    if (error instanceof MenuImportError) return { message: IMPORT_MESSAGES[error.code] };
    throw error;
  }

  const result = await importMenuFromImages(
    getPool(),
    { establishmentId: auth.active.establishmentId, userId: auth.userId },
    images,
    extractor,
  );
  refresh();
  if (!result.ok) return { message: IMPORT_MESSAGES[result.reason] };
  return {
    ok: true,
    message: `أُضيف ${arabicCount(result.items, ITEMS)} كمسودات في ${inSections(result.sections)}. راجع الأسعار ثم انشر.`,
  };
}
