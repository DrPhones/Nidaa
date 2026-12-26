"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { BUSINESS } from "@/lib/business-kind";
import { MAX_TABLE_ROWS, parseMenuTable } from "@/lib/menu-table";
import { blockedReason, requireOwner } from "@/server/dal";
import { ClaudeMenuExtractor } from "@/server/claude-menu-extractor";
import { getPool } from "@/server/db/pool";
import { ITEMS, SECTIONS, arabicCount, arabicNoun } from "@/lib/arabic-count";
import { decimalField, integerField, normalizeDecimalInput } from "@/lib/digits";
import {
  addPastedItems,
  createGroup,
  deleteGroup,
  groupInputSchema,
  moveRow,
  optionEditSchema,
  updateGroup,
  updateOption,
  type Movable,
} from "@/server/menu-options";
import { MAX_ITEM_PHOTO_BYTES, MAX_ITEM_PHOTOS } from "@/server/images";
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGES,
  MAX_IMPORTS_PER_DAY,
  MAX_TOTAL_IMAGE_BYTES,
  MenuImportError,
  detectImageType,
  importMenuFromImages,
  importMenuFromUrl,
  type ImportResult,
  type MenuImage,
} from "@/server/menu-import";
import {
  MAX_ADDONS_PER_ITEM,
  MAX_CHOICES_PER_GROUP,
  MAX_GROUPS_PER_ITEM,
  MAX_SIZES_PER_ITEM,
  MAX_PRICES_PER_CONFIRM,
  addOption,
  confirmImportedPrices,
  createItem,
  createSection,
  deleteItem,
  deleteOption,
  deleteSection,
  getMenu,
  itemInputSchema,
  optionInputSchema,
  priceSchema,
  publishAllDrafts,
  removeItemPhoto,
  sectionInputSchema,
  setItemPhoto,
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
    badges: formData.getAll("badges"),
  });
}

// Every action re-checks the session and role: rendering the form only for
// owners is not a security boundary. The establishment always comes from the
// session; the form only names which row to act on.

export async function createSectionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = sectionInputSchema.safeParse({ nameAr: formData.get("nameAr"), nameEn: formData.get("nameEn") });
  if (!input.success) return { message: firstError(input.error) };
  await createSection(getPool(), auth.active.establishmentId, input.data);
  refresh();
  return { ok: true };
}

export async function updateSectionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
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
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("sectionId"));
  if (!id.success) return { message: "قسم غير معروف" };
  const result = await deleteSection(getPool(), auth.active.establishmentId, id.data);
  refresh();
  if (result.ok) return { ok: true };
  return { message: result.reason === "has_items" ? "احذف أصناف القسم أو انقلها أولاً" : "القسم غير موجود" };
}

export async function createItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = readItem(formData);
  if (!input.success) return { message: firstError(input.error) };
  const result = await createItem(getPool(), auth.active.establishmentId, input.data);
  refresh();
  return result.ok ? { ok: true, message: "أُضيف الصنف كمسودة" } : { message: "القسم غير موجود" };
}

export async function updateItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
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
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  if (!(await deleteItem(getPool(), auth.active.establishmentId, id.data))) return { message: "الصنف غير موجود" };
  // The item's own page is gone with it.
  redirect("/dashboard/menu");
}

export async function addOptionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = optionInputSchema.safeParse({
    itemId: formData.get("itemId"),
    kind: formData.get("kind"),
    groupId: formData.get("groupId"),
    nameAr: formData.get("nameAr"),
    nameEn: formData.get("nameEn") ?? "",
    // A choice usually costs nothing extra, so an empty price there is zero.
    price: decimalField(formData.get("price")) || (formData.get("kind") === "choice" ? "0" : ""),
  });
  if (!input.success) return { message: firstError(input.error) };
  const result = await addOption(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "أُضيف" };
  if (result.reason === "too_many") {
    return { message: `الحد ${MAX_SIZES_PER_ITEM} أحجام و${MAX_ADDONS_PER_ITEM} إضافة لكل صنف، و${MAX_CHOICES_PER_GROUP} اختياراً لكل سؤال.` };
  }
  return { message: result.reason === "duplicate" ? "هذا الاسم موجود لهذا الصنف" : "الصنف غير موجود" };
}

export async function deleteOptionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("optionId"));
  if (!id.success) return { message: "خيار غير معروف" };
  const ok = await deleteOption(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "الخيار غير موجود" };
}

export async function updateOptionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("optionId"));
  const input = optionEditSchema.safeParse({ nameAr: formData.get("nameAr"), nameEn: formData.get("nameEn"), price: decimalField(formData.get("price")) || "0" });
  if (!id.success) return { message: "خيار غير معروف" };
  if (!input.success) return { message: firstError(input.error) };
  const result = await updateOption(getPool(), auth.active.establishmentId, id.data, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ" };
  return { message: result.reason === "duplicate" ? "هذا الاسم موجود لهذا الصنف" : "الخيار غير موجود" };
}

/** Adds a question about the item, or changes one when `groupId` is given. */
export async function saveGroupAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const input = groupInputSchema.safeParse({
    nameAr: formData.get("nameAr"),
    nameEn: formData.get("nameEn"),
    required: formData.get("required") === "on",
    maxChoices: integerField(formData.get("maxChoices")) || "1",
  });
  if (!input.success) return { message: firstError(input.error) };
  const groupId = idSchema.safeParse(formData.get("groupId"));
  const itemId = idSchema.safeParse(formData.get("itemId"));
  if (!groupId.success && !itemId.success) return { message: "صنف غير معروف" };
  const result = groupId.success
    ? await updateGroup(getPool(), auth.active.establishmentId, groupId.data, input.data)
    : await createGroup(getPool(), auth.active.establishmentId, itemId.data!, input.data);
  refresh();
  if (result.ok) return { ok: true, message: groupId.success ? "حُفظ" : "أُضيف السؤال. أضف اختياراته الآن." };
  return { message: { not_found: "الصنف غير موجود", too_many: `الحد ${MAX_GROUPS_PER_ITEM} أسئلة لكل صنف`, duplicate: "هذا السؤال موجود لهذا الصنف" }[result.reason] };
}

export async function deleteGroupAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("groupId"));
  if (!id.success) return { message: "سؤال غير معروف" };
  const ok = await deleteGroup(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "السؤال غير موجود" };
}

const MOVABLE = ["section", "item", "option", "group"] as const satisfies readonly Movable[];

/** Moves a row one place on the page. Called from the arrows, which are plain buttons. */
export async function moveAction(kind: Movable, id: string, direction: "up" | "down"): Promise<void> {
  const auth = await requireOwner();
  if (blockedReason(auth)) return;
  const input = z.object({ kind: z.enum(MOVABLE), id: z.uuid(), direction: z.enum(["up", "down"]) }).safeParse({ kind, id, direction });
  if (!input.success) return;
  await moveRow(getPool(), auth.active.establishmentId, input.data.kind, input.data.id, input.data.direction);
  refresh();
}

/** The usual sections of this kind of shop, for an empty menu. */
export async function addStarterSectionsAction(): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  // Offered to an empty menu only: a second press must not add them twice.
  if ((await getMenu(getPool(), auth.active.establishmentId)).length > 0) return { message: "المنيو فيه أقسام بالفعل" };
  for (const nameAr of BUSINESS[auth.active.businessKind].sections) await createSection(getPool(), auth.active.establishmentId, { nameAr, nameEn: null });
  refresh();
  return { ok: true };
}

/** Items pasted from Excel, as drafts. All of them or none: a half-added list is hard to continue. */
export async function pasteItemsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const text = formData.get("table");
  if (typeof text !== "string" || text.trim() === "") return { message: "الصق الجدول أولاً" };
  if (text.length > 400_000) return { message: `الجدول كبير. الصق حتى ${MAX_TABLE_ROWS} صنف في المرة.` };
  const { rows, problems } = parseMenuTable(text);
  if (problems.length > 0) {
    const shown = problems.slice(0, 5).map((p) => `سطر ${p.row}: ${p.message}`);
    return { message: `لم يُضف شيء. ${shown.join("، ")}${problems.length > 5 ? `، و${problems.length - 5} أخرى` : ""}` };
  }
  if (rows.length === 0) return { message: "لم نجد أصنافاً. الأعمدة بالترتيب: القسم، الاسم، السعر." };
  const result = await addPastedItems(getPool(), auth.active.establishmentId, rows);
  refresh();
  return { ok: true, message: `أُضيف ${arabicCount(result.items, ITEMS)} كمسودات. راجعها ثم انشرها.` };
}

export async function togglePublishedAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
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
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const result = await publishAllDrafts(getPool(), auth.active.establishmentId);
  refresh();
  if (result.published === 0 && result.leftNeedingReview === 0) return { ok: true, message: "لا مسودات للنشر." };
  const published = result.published > 0 ? `نُشر ${arabicCount(result.published, ITEMS)}. ` : "";
  const left =
    result.leftNeedingReview > 0
      ? `بقي في المسودات ${arabicCount(result.leftNeedingReview, ITEMS)} بسعر ينتظر اعتمادك من «راجع الأسعار».`
      : "";
  return { ok: true, message: `${published}${left}`.trim() };
}

export async function toggleSoldOutAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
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
  not_configured: "الاستيراد التلقائي غير مفعّل بعد. أضف الأقسام والأصناف يدوياً من هذه الصفحة.",
  refused: "تعذّرت قراءة هذا المنيو. جرّب صوراً أخرى أو رابطاً آخر.",
  unreadable: "لم نجد أصنافاً واضحة. صوّر المنيو بوضوح أكثر، أو تأكد أن الرابط يفتح صفحة المنيو نفسها.",
  too_long: "المنيو طويل على استيراد واحد. استورده على دفعتين.",
  too_many_items: "عدد الأصناف كبير جداً. استورد المنيو على دفعتين.",
  busy: "الخدمة مشغولة الآن. حاول بعد دقيقة.",
  unavailable: "الخدمة غير متاحة الآن. حاول بعد قليل.",
  invalid_image: "تعذّر قراءة الصورة. جرّب صورة JPEG أو PNG أوضح.",
  invalid_url: "الرابط غير صحيح. انسخ رابط صفحة المنيو كاملاً، مثل https://example.com/menu",
  link_unreadable: "تعذّر فتح الرابط. تأكد أنه يفتح بلا تسجيل دخول. إن كان المنيو ملفاً على موقع آخر فالصق رابط الملف نفسه، أو استورد المنيو من صور.",
};

function importOutcome(result: ImportResult): ActionState {
  if (!result.ok) return { message: IMPORT_MESSAGES[result.reason] };
  const photos = result.photos > 0 ? `، ومعها ${result.photos === 1 ? "صورة واحدة" : `${result.photos} صور`} للأصناف` : "";
  return {
    ok: true,
    message: `أُضيف ${arabicCount(result.items, ITEMS)} كمسودات في ${inSections(result.sections)}${photos}. راجع الأسعار ثم انشر.`,
  };
}

function newExtractor(): ClaudeMenuExtractor | ActionState {
  try {
    return new ClaudeMenuExtractor();
  } catch (error) {
    if (error instanceof MenuImportError) return { message: IMPORT_MESSAGES[error.code] };
    throw error;
  }
}

/**
 * Imports a menu from photos. Each photo may come with a small display copy
 * («thumb», same order): when the photo shows one dish, that copy becomes the
 * item's photo. A missing or bad display copy never fails the import.
 */
export async function importMenuAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const files = formData.getAll("photo").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { message: "اختر صور المنيو" };
  if (files.length > MAX_IMAGES) return { message: `حتى ${MAX_IMAGES} صورة في الاستيراد الواحد.` };
  if (files.some((f) => f.size > MAX_IMAGE_BYTES) || files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_IMAGE_BYTES) {
    return { message: "الصور كبيرة. صغّرها أو استورد عدداً أقل في المرة." };
  }
  const thumbs = formData.getAll("thumb").filter((f): f is File => f instanceof File);
  const paired = thumbs.length === files.length;
  const images: MenuImage[] = [];
  for (const [index, file] of files.entries()) {
    const data = Buffer.from(await file.arrayBuffer());
    const mediaType = detectImageType(data);
    if (!mediaType) return { message: "أحد الملفات ليس صورة JPEG أو PNG أو WebP." };
    const image: MenuImage = { data, mediaType };
    const thumb = paired ? thumbs[index] : undefined;
    if (thumb && thumb.size > 0 && thumb.size <= MAX_ITEM_PHOTO_BYTES) {
      const thumbData = Buffer.from(await thumb.arrayBuffer());
      const thumbType = detectImageType(thumbData);
      if (thumbType) image.thumb = { data: thumbData, mediaType: thumbType };
    }
    images.push(image);
  }

  const extractor = newExtractor();
  if (!(extractor instanceof ClaudeMenuExtractor)) return extractor;
  const result = await importMenuFromImages(
    getPool(),
    { establishmentId: auth.active.establishmentId, userId: auth.userId },
    images,
    extractor,
  );
  refresh();
  return importOutcome(result);
}

/** Imports the menu shown at a web address (a page or a PDF). */
export async function importMenuUrlAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const url = formData.get("url");
  if (typeof url !== "string" || url.trim() === "") return { message: "الصق رابط المنيو" };
  const extractor = newExtractor();
  if (!(extractor instanceof ClaudeMenuExtractor)) return extractor;
  const result = await importMenuFromUrl(
    getPool(),
    { establishmentId: auth.active.establishmentId, userId: auth.userId },
    url,
    extractor,
  );
  refresh();
  return importOutcome(result);
}

const PHOTO_PROBLEMS = {
  too_big: "الصورة كبيرة. جرّب صورة أخرى.",
  not_an_image: "الملف ليس صورة PNG أو JPEG أو WebP.",
  not_found: "الصنف غير موجود",
  too_many: `وصلت إلى حد ${MAX_ITEM_PHOTOS} صورة للمنيو. احذف صورة قبل إضافة أخرى.`,
} as const;

export async function setItemPhotoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { message: "اختر صورة الصنف" };
  if (file.size > MAX_ITEM_PHOTO_BYTES) return { message: "الصورة كبيرة. جرّب صورة أخرى." };
  const result = await setItemPhoto(getPool(), auth.active.establishmentId, id.data, Buffer.from(await file.arrayBuffer()));
  refresh();
  if (result.ok) return { ok: true, message: "حُفظت الصورة" };
  return { message: PHOTO_PROBLEMS[result.reason] };
}

/** As many as one request carries: the browser sends a long list in parts, so one lost part is not the whole list. */
const PHOTOS_PER_REQUEST = 6;

export type PhotoBatchResult = { message?: string; problems: { itemId: string; message: string }[] };

/**
 * Photos of several items at once: `itemId` and `photo` in pairs. Each is
 * checked and stored on its own, and what failed is named, so the owner
 * repeats only that. The page refreshes itself after the last part.
 */
export async function setItemPhotosAction(formData: FormData): Promise<PhotoBatchResult> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked, problems: [] };
  const ids = z.array(idSchema).min(1).max(PHOTOS_PER_REQUEST).safeParse(formData.getAll("itemId"));
  const files = formData.getAll("photo");
  if (!ids.success || files.length !== ids.data.length) return { message: "تعذّر قراءة الصور. حدّث الصفحة وحاول مرة أخرى.", problems: [] };
  const problems: PhotoBatchResult["problems"] = [];
  for (const [i, itemId] of ids.data.entries()) {
    const file = files[i];
    if (!(file instanceof File) || file.size > MAX_ITEM_PHOTO_BYTES) {
      problems.push({ itemId, message: PHOTO_PROBLEMS.too_big });
      continue;
    }
    const result = await setItemPhoto(getPool(), auth.active.establishmentId, itemId, Buffer.from(await file.arrayBuffer()));
    if (!result.ok) problems.push({ itemId, message: PHOTO_PROBLEMS[result.reason] });
  }
  return { problems };
}

export async function removeItemPhotoAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const id = idSchema.safeParse(formData.get("itemId"));
  if (!id.success) return { message: "صنف غير معروف" };
  await removeItemPhoto(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return { ok: true, message: "حُذفت الصورة" };
}

/**
 * The review screen: every field named «price:<item id>» is a price the owner
 * saw and left or corrected. Empty fields are skipped (those items stay in
 * review). With the «publish» button the confirmed items go live at once.
 */
export async function confirmPricesAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const entries: { itemId: string; price: string }[] = [];
  let skipped = 0;
  for (const [name, value] of formData.entries()) {
    if (!name.startsWith("price:") || typeof value !== "string") continue;
    const id = idSchema.safeParse(name.slice("price:".length));
    if (!id.success) return { message: "صنف غير معروف" };
    // Typed on an Arabic keyboard: «١٨» or «٢٥٫٥٠» become 18 and 25.50 before validation.
    const typed = normalizeDecimalInput(value);
    if (typed === "") {
      skipped++;
      continue;
    }
    const price = priceSchema.safeParse(typed);
    if (!price.success) return { message: `السعر «${value.trim().slice(0, 20)}» غير صحيح. اكتب رقماً مثل 25.50` };
    // One price per item: a form that names an item twice is not the screen we rendered.
    if (entries.some((entry) => entry.itemId === id.data)) return { message: "صنف مكرر في الطلب. حدّث الصفحة وحاول مرة أخرى." };
    entries.push({ itemId: id.data, price: price.data });
  }
  if (entries.length === 0) return { message: "اكتب سعراً واحداً على الأقل." };
  if (entries.length > MAX_PRICES_PER_CONFIRM) return { message: "عدد الأصناف كبير. اعتمدها على دفعتين." };
  const publish = formData.get("publish") === "1";
  const result = await confirmImportedPrices(getPool(), auth.active.establishmentId, auth.userId, entries, publish);
  refresh();
  const left = skipped > 0 ? ` بقي ${arabicCount(skipped, ITEMS)} بلا سعر.` : "";
  if (result.confirmed === 0) return { ok: true, message: `لا أسعار جديدة للاعتماد.${left}` };
  return {
    ok: true,
    message: `${publish ? "اعتُمد ونُشر" : "اعتُمد سعر"} ${arabicCount(result.confirmed, ITEMS)}.${left}`,
  };
}
