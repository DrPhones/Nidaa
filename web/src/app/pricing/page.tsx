import type { Metadata } from "next";
import Link from "next/link";
import { CheckIcon } from "@/components/icons";
import { formatPrice } from "@/lib/price";
import { getPool } from "@/server/db/pool";
import { listPublishedPlans } from "@/server/platform-admin";
import { whatsappUrl } from "../_marketing/content";

export const metadata: Metadata = { title: "الأسعار", description: "باقات المنيو والطلب ونداء العميل للمطاعم والكافيهات والمحلات التي تجهّز الطلبات." };
export const dynamic = "force-dynamic";

/** Only plans the administrator published. With none, it says so: no price is invented here. */
export default async function PricingPage() {
  const plans = await listPublishedPlans(getPool());
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 p-4 py-8 sm:p-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start"><span aria-hidden="true">→</span> الصفحة الرئيسية</Link>
        <h1 className="text-3xl font-bold sm:text-4xl">الأسعار</h1>
      </header>
      {plans.length === 0 ? (
        <section className="flex flex-col items-start gap-4 rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8">
          <p className="max-w-prose text-lg text-pretty">لم نعلن الباقات بعد. جرّب نسخة العرض كاملة، وراسلنا لنتفق على ما يناسب محلك.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/demo" className="btn-primary inline-flex min-h-12 items-center">جرّب نسخة العرض</Link>
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex min-h-12 items-center">راسلنا على واتساب</a>
          </div>
        </section>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => (
            <li key={p.id} className="flex flex-col gap-4 rounded-3xl border border-zinc-200 bg-white p-6">
              <h2 className="text-xl font-bold">{p.nameAr}</h2>
              <p><bdi className="text-3xl font-bold">{formatPrice(p.monthlyPrice)}</bdi> شهرياً</p>
              {p.yearlyPrice && <p className="text-zinc-700">أو <bdi>{formatPrice(p.yearlyPrice)}</bdi> سنوياً</p>}
              <ul className="flex flex-col gap-2">
                {p.featuresAr.split("\n").filter((f) => f.trim()).map((f) => <li key={f} className="flex gap-2"><CheckIcon size={18} className="mt-1 shrink-0 text-brand" />{f}</li>)}
              </ul>
              <Link href="/login" className="btn-primary mt-auto inline-flex min-h-12 items-center justify-center">ابدأ</Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
