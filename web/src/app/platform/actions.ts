"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { decimalField, integerField } from "@/lib/digits";
import { requirePlatformAdmin } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import {
  addInvoice,
  archivePlan,
  invoiceSchema,
  planSchema,
  savePlan,
  saveSubscription,
  setSuspended,
  settleInvoice,
  subscriptionSchema,
} from "@/server/platform-admin";

// Every action asks again who is acting; the database checks the administrator once more.
const id = z.uuid();
const firstError = (error: z.ZodError): ActionState => ({ message: error.issues[0]?.message ?? "بيانات غير صحيحة" });

export async function suspendAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requirePlatformAdmin();
  const shop = id.safeParse(formData.get("shopId"));
  if (!shop.success) return { message: "منشأة غير معروفة" };
  const reason = formData.get("suspend") === "1" ? z.string().trim().min(1, "اكتب سبب الإيقاف").max(200).safeParse(formData.get("reason")) : null;
  if (reason && !reason.success) return firstError(reason.error);
  const done = await setSuspended(getPool(), auth.userId, shop.data, reason ? reason.data : null);
  refresh();
  return done ? { ok: true } : { message: "المنشأة غير موجودة" };
}

export async function savePlanAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requirePlatformAdmin();
  const input = planSchema.safeParse({
    nameAr: formData.get("nameAr"),
    nameEn: formData.get("nameEn"),
    monthlyPrice: decimalField(formData.get("monthlyPrice")),
    yearlyPrice: decimalField(formData.get("yearlyPrice")),
    maxBranches: integerField(formData.get("maxBranches")) ?? "",
    featuresAr: formData.get("featuresAr"),
    featuresEn: formData.get("featuresEn"),
    published: formData.get("published") === "on",
  });
  if (!input.success) return firstError(input.error);
  const plan = id.safeParse(formData.get("planId"));
  const saved = await savePlan(getPool(), auth.userId, plan.success ? plan.data : null, input.data);
  refresh();
  return saved ? { ok: true, message: "حُفظت الباقة" } : { message: "الباقة غير موجودة" };
}

export async function archivePlanAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requirePlatformAdmin();
  const plan = id.safeParse(formData.get("planId"));
  const done = plan.success && (await archivePlan(getPool(), auth.userId, plan.data));
  refresh();
  return done ? { ok: true } : { message: "الباقة غير موجودة" };
}

export async function saveSubscriptionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requirePlatformAdmin();
  const shop = id.safeParse(formData.get("shopId"));
  const input = subscriptionSchema.safeParse({ planId: formData.get("planId"), status: formData.get("status"), periodEndsOn: formData.get("periodEndsOn") });
  if (!shop.success) return { message: "منشأة غير معروفة" };
  if (!input.success) return firstError(input.error);
  await saveSubscription(getPool(), auth.userId, shop.data, input.data);
  refresh();
  return { ok: true, message: "حُفظ الاشتراك" };
}

export async function addInvoiceAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requirePlatformAdmin();
  const shop = id.safeParse(formData.get("shopId"));
  const input = invoiceSchema.safeParse({ description: formData.get("description"), amount: decimalField(formData.get("amount")), dueOn: formData.get("dueOn") });
  if (!shop.success) return { message: "منشأة غير معروفة" };
  if (!input.success) return firstError(input.error);
  await addInvoice(getPool(), auth.userId, shop.data, input.data);
  refresh();
  return { ok: true, message: "أُضيفت الفاتورة" };
}

export async function settleInvoiceAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requirePlatformAdmin();
  const input = z.object({ invoiceId: id, as: z.enum(["paid", "void"]) }).safeParse({ invoiceId: formData.get("invoiceId"), as: formData.get("as") });
  const done = input.success && (await settleInvoice(getPool(), auth.userId, input.data.invoiceId, input.data.as));
  refresh();
  return done ? { ok: true } : { message: "الفاتورة سُوّيت من قبل" };
}
