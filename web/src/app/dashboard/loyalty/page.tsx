import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireActive } from "@/server/dal";
import { CARDS, arabicCount } from "@/lib/arabic-count";
import { getPool } from "@/server/db/pool";
import { getProgram, loyaltyStats } from "@/server/loyalty";
import { ProgramForm } from "./program-form";
import { StaffRedeem } from "./staff-redeem";

export const metadata: Metadata = { title: "بطاقة الأختام" };

async function Loyalty() {
  const auth = await requireActive();
  const isOwner = auth.active.role === "owner";
  const [program, stats] = await Promise.all([
    getProgram(getPool(), auth.active.establishmentId),
    isOwner ? loyaltyStats(getPool(), auth.active.establishmentId, 90) : Promise.resolve(null),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold">بطاقة الأختام</h1>
      <p className="text-sm text-zinc-600">
        العميل يحصل على البطاقة من صفحة طلبه بدون رقم جوال، وكل طلب يستلمه يضيف ختماً تلقائياً. الطلب الملغى لا يُختم.
      </p>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">صرف مكافأة</h2>
        <StaffRedeem />
      </section>
      {isOwner && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">إعداد البرنامج</h2>
          <ProgramForm program={program} />
          {stats && (
            <p className="text-sm text-zinc-600">
              {stats.cards === 0
                ? "لا بطاقات بعد."
                : `${arabicCount(stats.cards, CARDS)}. استُخدم منها في آخر 90 يوماً: ${stats.activeCards}. المكافآت المصروفة في نفس الفترة: ${stats.redemptions}.`}
            </p>
          )}
          <p className="text-xs text-zinc-500">
            إضافة البطاقة إلى Apple Wallet وGoogle Wallet تتطلب حسابَي مطوّر، وتُفعَّل لاحقاً.
          </p>
        </section>
      )}
    </div>
  );
}

export default function LoyaltyPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Loyalty />
      </Suspense>
    </main>
  );
}
