"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import {
  BAD_MAPS_LINK_MESSAGE,
  countLocationLookup,
  lookupBranchLocation,
  parseGoogleMapsUrl,
  setBranchLocation,
  type LocationSuggestion,
} from "@/server/branch-location";
import { closeBranch, reopenBranch } from "@/server/branch-settings";
import { blockedReason, mayUseBranch, requireManager, requireOwner, type ActiveAuth } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { appUrl } from "@/server/http";
import {
  addBranch,
  addStaff,
  branchInputSchema,
  listStaff,
  MAX_BRANCHES,
  MAX_MEMBERS,
  removeStaff,
  staffInputSchema,
  updateBranch,
  updateStaff,
} from "@/server/staff";

export type AddStaffState = ActionState & { loginUrl?: string; email?: string };

const notYours: ActionState = { message: "لا تملك صلاحية على هذا العضو" };

/** A branch manager manages the cashiers of their own branch; everyone else is the owner's to change. */
async function mayManage(auth: ActiveAuth, userId: string): Promise<boolean> {
  if (auth.active.role === "owner") return true;
  const member = (await listStaff(getPool(), auth.active.establishmentId)).find((m) => m.userId === userId);
  return member?.role === "cashier" && member.branchId !== null && member.branchId === auth.active.branchId;
}

export async function addStaffAction(_: AddStaffState, formData: FormData): Promise<AddStaffState> {
  const auth = await requireManager();
  // Sends a person an account: closed in a demo shop.
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const input = staffInputSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
    branchId: formData.get("branchId"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  if (auth.active.role !== "owner" && (input.data.role !== "cashier" || !(await mayUseBranch(auth, input.data.branchId)))) return notYours;
  const result = await addStaff(getPool(), auth.active.establishmentId, input.data, auth.userId);
  refresh();
  if (result.ok) {
    return {
      ok: true,
      message: `أُضيف ${input.data.email}.`,
      // What to tell the new member: where to sign in, with this same email.
      loginUrl: `${appUrl()}/login`,
      email: input.data.email,
    };
  }
  const messages = {
    already_member: "هذا البريد عضو في المنشأة مسبقاً",
    branch_not_found: "الفرع غير موجود",
    too_many: `الحد ${MAX_MEMBERS} عضواً`,
  } as const;
  return { message: messages[result.reason] };
}

export async function updateStaffAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const input = z
    .object({ userId: z.uuid(), role: z.enum(["branch_manager", "cashier"]), branchId: z.uuid() })
    .safeParse({ userId: formData.get("userId"), role: formData.get("role"), branchId: formData.get("branchId") });
  if (!input.success) return { message: "بيانات غير صحيحة" };
  const result = await updateStaff(getPool(), auth.active.establishmentId, input.data.userId, input.data, auth.userId);
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ" };
  return { message: result.reason === "branch_not_found" ? "الفرع غير موجود" : "العضو غير موجود" };
}

export async function removeStaffAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireManager();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const id = z.uuid().safeParse(formData.get("userId"));
  if (!id.success) return { message: "عضو غير معروف" };
  if (!(await mayManage(auth, id.data))) return notYours;
  const ok = await removeStaff(getPool(), auth.active.establishmentId, id.data, auth.userId);
  refresh();
  return ok ? { ok: true } : { message: "لا يمكن إزالة هذا العضو" };
}

export async function saveBranchAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const input = branchInputSchema.safeParse({
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    dayStartsAt: formData.get("dayStartsAt"),
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const branchId = formData.get("branchId");
  const result =
    typeof branchId === "string" && branchId
      ? z.uuid().safeParse(branchId).success
        ? await updateBranch(getPool(), auth.active.establishmentId, branchId, input.data)
        : ({ ok: false, reason: "not_found" } as const)
      : await addBranch(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ الفرع" };
  const messages = {
    bad_timezone: "المنطقة الزمنية غير معروفة",
    too_many: `الحد ${MAX_BRANCHES} فرعاً`,
    not_found: "الفرع غير موجود",
    duplicate_name: "يوجد فرع بهذا الاسم. اختر اسماً مختلفاً.",
  } as const;
  return { message: messages[result.reason] };
}

export async function closeBranchAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = z.uuid().safeParse(formData.get("branchId"));
  if (!id.success) return { message: "الفرع غير موجود" };
  const result = await closeBranch(getPool(), auth.active.establishmentId, id.data, auth.userId);
  refresh();
  if (result === "ok") return { ok: true };
  return { message: { not_found: "الفرع غير موجود", last_branch: "هذا فرعك الوحيد. أضف فرعاً آخر أولاً.", open_orders: "في الفرع طلبات لم تنتهِ. سلّمها أو ألغِها أولاً." }[result] };
}

export async function reopenBranchAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth);
  if (blocked) return { message: blocked };
  const id = z.uuid().safeParse(formData.get("branchId"));
  if (!id.success) return { message: "الفرع غير موجود" };
  const done = await reopenBranch(getPool(), auth.active.establishmentId, id.data, auth.userId);
  refresh();
  if (done === "ok") return { ok: true };
  return { message: done === "too_many" ? "وصلت حد الفروع في باقتك. أغلق فرعاً آخر أولاً." : "الفرع غير موجود" };
}

export type LookupLocationState = { ok: boolean; message: string; suggestion?: LocationSuggestion };

const COPY_LONG_LINK = "افتح الرابط في المتصفح وانسخ الرابط الطويل من شريط العنوان، أو اكتب العنوان بنفسك.";

/**
 * Reads the branch's address from its Google Maps link, for the owner to
 * review. Runs on the server (the browser may only talk to this site) and
 * saves nothing: the owner presses «حفظ» after checking the fields.
 */
export async function lookupBranchLocationAction(url: string): Promise<LookupLocationState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { ok: false, message: blocked };
  if (typeof url !== "string") return { ok: false, message: BAD_MAPS_LINK_MESSAGE };
  // A link that is not a map link costs nothing and contacts nothing; only real lookups are counted.
  if (!parseGoogleMapsUrl(url)) return { ok: false, message: BAD_MAPS_LINK_MESSAGE };
  if (!(await countLocationLookup(getPool(), auth.active.establishmentId))) {
    return { ok: false, message: "وصلت حد جلب العناوين لليوم. اكتب العنوان بنفسك، أو حاول غداً." };
  }
  const result = await lookupBranchLocation(url);
  if (!result.ok) {
    const messages = {
      bad_link: BAD_MAPS_LINK_MESSAGE,
      unreachable: "تعذّر فتح الرابط الآن. حاول بعد قليل، أو اكتب العنوان بنفسك.",
      unresolved: `تعذّر قراءة هذا الرابط المختصر. ${COPY_LONG_LINK}`,
      outside_allowlist: `هذا الرابط لا يوصل إلى خرائط قوقل. ${COPY_LONG_LINK}`,
      too_many_redirects: `تعذّر قراءة هذا الرابط المختصر. ${COPY_LONG_LINK}`,
    } as const;
    return { ok: false, message: messages[result.reason] };
  }
  const s = result.suggestion;
  if (s.latitude === null) {
    return { ok: false, message: `الرابط صحيح لكنه لا يحمل موقعاً نقرأ منه العنوان. ${COPY_LONG_LINK}`, suggestion: s };
  }
  if (!s.street && !s.district && !s.city) {
    return { ok: false, message: "قرأنا موقع الفرع من الرابط لكن لم نجد عنوانه. تأكد من العنوان المكتوب أو اكتبه بنفسك، ثم اضغط «حفظ الموقع».", suggestion: s };
  }
  return { ok: true, message: "جُلب العنوان. راجعه وصحّحه إن لزم، ثم اضغط «حفظ الموقع».", suggestion: s };
}

export async function saveBranchLocationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const result = await setBranchLocation(getPool(), auth.active.establishmentId, text("branchId"), {
    mapsUrl: text("mapsUrl"),
    latitude: text("latitude"),
    longitude: text("longitude"),
    street: text("street"),
    district: text("district"),
    city: text("city"),
  });
  refresh();
  if (result.ok) return { ok: true, message: "حُفظ موقع الفرع" };
  return { message: result.reason === "invalid" ? result.message : "الفرع غير موجود" };
}
