"use server";

import { redirect } from "next/navigation";
import { setActiveEstablishment } from "@/server/auth/sessions";
import { isDemoVisitor, requireUser } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { createEstablishment, newEstablishmentSchema } from "@/server/establishments";
import { readSessionToken } from "@/server/session-cookie";
import { toLatinDigits } from "@/lib/digits";
import { suggestSlug } from "@/lib/slug";

export type OnboardingState = {
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  /** The form's values to show again after a refusal (the link may be replaced by a suggestion). */
  values?: { name: string; slug: string; branchName: string; kind: string };
};

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function createEstablishmentAction(_: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const auth = await requireUser();
  const values = { name: text(formData, "name"), slug: text(formData, "slug"), branchName: text(formData, "branchName"), kind: text(formData, "kind") };
  if (isDemoVisitor(auth)) return { message: "أنت داخل بنسخة العرض. اخرج منها ثم سجّل ببريدك لتنشئ محلك.", values };
  const parsed = newEstablishmentSchema.safeParse({
    name: values.name,
    slug: toLatinDigits(values.slug),
    branchName: values.branchName,
    kind: values.kind,
  });
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    if (fieldErrors.slug) {
      // «Ward Cafe» → offer «ward-cafe» in the field; the owner checks it and presses the button again.
      const suggestion = suggestSlug(values.slug);
      if (suggestion && suggestion !== values.slug) {
        fieldErrors.slug = [`الرابط بحروف إنجليزية صغيرة وأرقام وشرطة فقط، بلا مسافات. كتبنا لك ${suggestion}، راجعه ثم اضغط «إنشاء المنشأة».`];
        return { fieldErrors, values: { ...values, slug: suggestion } };
      }
      fieldErrors.slug = ["اكتب الرابط بحروف إنجليزية صغيرة وأرقام وشرطة، من 3 إلى 40 حرفاً، مثل ward-cafe"];
    }
    return { fieldErrors, values };
  }

  const result = await createEstablishment(getPool(), auth.userId, parsed.data);
  if (!result.ok) {
    if (result.reason === "slug_taken") {
      return { fieldErrors: { slug: ["هذا الرابط مستخدم. اختر رابطاً آخر."] }, values };
    }
    return { message: "وصلت إلى الحد الأقصى لعدد المنشآت في حسابك.", values };
  }

  const token = await readSessionToken();
  if (token) await setActiveEstablishment(getPool(), token, result.establishmentId);
  redirect("/dashboard");
}
