"use server";

import { redirect } from "next/navigation";
import { setActiveEstablishment } from "@/server/auth/sessions";
import { requireUser } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { createEstablishment, newEstablishmentSchema } from "@/server/establishments";
import { readSessionToken } from "@/server/session-cookie";

export type OnboardingState = { message?: string; fieldErrors?: Record<string, string[] | undefined> };

export async function createEstablishmentAction(_: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const auth = await requireUser();
  const parsed = newEstablishmentSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    branchName: formData.get("branchName"),
  });
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const result = await createEstablishment(getPool(), auth.userId, parsed.data);
  if (!result.ok) {
    return {
      message:
        result.reason === "slug_taken"
          ? "هذا الرابط مستخدم. اختر رابطاً آخر."
          : "وصلت إلى الحد الأقصى لعدد المنشآت في حسابك.",
    };
  }

  const token = await readSessionToken();
  if (token) await setActiveEstablishment(getPool(), token, result.establishmentId);
  redirect("/dashboard");
}
