import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ShopLogo } from "@/components/shop-logo";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { getCardByToken } from "@/server/loyalty";
import { DeleteCard } from "./delete-card";
import { RememberCard } from "./remember-card";

export const metadata: Metadata = { title: "بطاقة الأختام", robots: { index: false, follow: false } };

async function Card({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await params;
  const [card, branding] = await Promise.all([getCardByToken(getPool(), slug, token), getPublicBranding(getPool(), slug)]);
  if (!card) notFound();
  const required = card.program?.stampsRequired ?? 0;
  // A reward waiting: show a full card; otherwise the progress toward the next one.
  const filled = !required ? 0 : card.rewardsAvailable > 0 ? Math.min(required, card.stamps) : card.stamps % required;
  return (
    <div style={brandStyle(branding)} className="flex flex-1 flex-col">
      <RememberCard slug={slug} token={token} />
      <header className="flex flex-col items-center gap-1 border-b border-zinc-200 bg-white p-4 text-center">
        <ShopLogo slug={slug} version={branding?.logoVersion ?? null} />
        <span className="font-bold">{card.establishmentName}</span>
        <span className="text-sm text-zinc-500">بطاقة الأختام</span>
      </header>
      <section className="flex flex-1 flex-col items-center gap-5 p-6 text-center">
        {card.program?.active ? (
          <>
            <p className="text-zinc-700">
              كل {required} أختام = <strong>{card.program.reward}</strong>
            </p>
            <ul className="grid grid-cols-5 gap-3" aria-label={`${filled} من ${required} أختام`}>
              {Array.from({ length: required }, (_, i) => (
                <li
                  key={i}
                  className={`flex h-12 w-12 items-center justify-center rounded-full border-2 text-xl ${
                    i < filled ? "border-brand bg-brand text-white" : "border-zinc-300 text-zinc-300"
                  }`}
                  aria-hidden="true"
                >
                  ★
                </li>
              ))}
            </ul>
            {card.rewardsAvailable > 0 && (
              <p className="rounded-xl bg-emerald-50 px-4 py-3 font-semibold text-emerald-800">
                لك {card.rewardsAvailable === 1 ? "مكافأة" : `${card.rewardsAvailable} مكافآت`}! اعرض الرمز على الكاشير.
              </p>
            )}
            {card.pending > 0 && <p className="text-sm text-zinc-500">{card.pending} طلب يُختم بعد استلامه.</p>}
          </>
        ) : (
          <p className="text-zinc-600">برنامج الأختام متوقف حالياً.</p>
        )}
        <div className="flex flex-col items-center gap-1">
          <span className="text-sm text-zinc-500">رمز بطاقتك للكاشير</span>
          <span className="font-mono text-3xl font-black tracking-widest" dir="ltr" data-testid="card-code">
            {card.code}
          </span>
        </div>
        <p className="max-w-xs text-xs text-zinc-500">احفظ رابط هذه الصفحة. لا نطلب رقم جوالك ولا بريدك.</p>
        <DeleteCard slug={slug} token={token} />
      </section>
      <footer className="p-4 text-center">
        <Link href={`/m/${card.establishmentSlug}`} className="btn-link inline-flex min-h-11 items-center">
          تصفّح المنيو
        </Link>
      </footer>
    </div>
  );
}

export default function CardPage({ params }: PageProps<"/c/[slug]/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-1 flex-col">
      <Suspense fallback={<p className="p-6 text-center text-zinc-500">جارٍ التحميل…</p>}>
        <Card params={params} />
      </Suspense>
    </main>
  );
}
