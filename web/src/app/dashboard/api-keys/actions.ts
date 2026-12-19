"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/action-form";
import { createApiKey, MAX_ACTIVE_API_KEYS, newApiKeySchema, revokeApiKey } from "@/server/api-keys";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";

export type CreateApiKeyState = ActionState & { key?: string };

export async function createApiKeyAction(_: CreateApiKeyState, formData: FormData): Promise<CreateApiKeyState> {
  const auth = await requireOwner();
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
