import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { isDemoVisitor, requireUser } from "@/server/dal";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "منشأة جديدة" };

async function Gate() {
  // Only signed-in users may create an establishment; the action checks again.
  if (isDemoVisitor(await requireUser())) redirect("/dashboard");
  return (
    <>
      <OnboardingForm />
      <Link href="/account" className="btn-link inline-flex min-h-11 items-center self-center">
        حسابي
      </Link>
    </>
  );
}

export default function OnboardingPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">أنشئ منشأتك</h1>
        <p className="text-sm text-zinc-600">تقدر تضيف فروعاً أخرى لاحقاً.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-600">جارٍ التحميل…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
