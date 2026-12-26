"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { createApiKey, MAX_ACTIVE_API_KEYS, newApiKeySchema, revokeApiKey } from "@/server/api-keys";
import { blockedReason, requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { createWebhookEndpoint, disableWebhookEndpoint, loadWebhookKey, MAX_WEBHOOK_ENDPOINTS } from "@/server/webhooks";

export type CreateApiKeyState = ActionState & { key?: string };

export async function createApiKeyAction(_: CreateApiKeyState, formData: FormData): Promise<CreateApiKeyState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const branch = formData.get("branchId");
  const input = newApiKeySchema.safeParse({
    name: formData.get("name"),
    branchId: branch === "all" ? null : branch,
    isTest: formData.get("mode") === "test",
  });
  if (!input.success) return { message: input.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  const result = await createApiKey(getPool(), auth.active.establishmentId, input.data);
  refresh();
  if (!result.ok) {
    return {
      message: result.reason === "too_many_keys" ? `الحد ${MAX_ACTIVE_API_KEYS} مفتاحاً نشطاً. ألغِ مفتاحاً قديماً أولاً.` : "الفرع غير موجود",
    };
  }
  // Shown once: only the key's hash is stored.
  return { ok: true, key: result.key };
}

export async function revokeApiKeyAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = z.uuid().safeParse(formData.get("keyId"));
  if (!id.success) return { message: "مفتاح غير معروف" };
  const ok = await revokeApiKey(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "المفتاح غير موجود" };
}

export type CreateWebhookState = ActionState & { secret?: string };

export async function createWebhookAction(_: CreateWebhookState, formData: FormData): Promise<CreateWebhookState> {
  const auth = await requireOwner();
  const blocked = blockedReason(auth, true);
  if (blocked) return { message: blocked };
  const serverKey = loadWebhookKey(process.env.WEBHOOK_SECRET_KEY);
  if (!serverKey) return { message: "الـ Webhooks غير مفعّلة على الخادم بعد." };
  const url = z.string().trim().min(1, "اكتب الرابط").max(500).safeParse(formData.get("url"));
  if (!url.success) return { message: url.error.issues[0]?.message ?? "رابط غير صالح" };
  const result = await createWebhookEndpoint(
    getPool(),
    auth.active.establishmentId,
    { url: url.data, isTest: formData.get("mode") === "test" },
    serverKey,
  );
  refresh();
  if (!result.ok) {
    return { message: result.reason === "too_many" ? `الحد ${MAX_WEBHOOK_ENDPOINTS} روابط نشطة.` : result.message };
  }
  // Shown once: the secret is derived on the server and never stored.
  return { ok: true, secret: result.secret };
}

export async function disableWebhookAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await requireOwner();
  const id = z.uuid().safeParse(formData.get("endpointId"));
  if (!id.success) return { message: "رابط غير معروف" };
  const ok = await disableWebhookEndpoint(getPool(), auth.active.establishmentId, id.data);
  refresh();
  return ok ? { ok: true } : { message: "الرابط غير موجود" };
}
