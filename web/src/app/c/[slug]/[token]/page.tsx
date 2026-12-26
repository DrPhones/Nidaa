import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StarIcon } from "@/components/icons";
import { LangSwitch } from "@/components/lang-switch";
import { ShopLogo } from "@/components/shop-logo";
import { CUSTOMER_TEXT } from "@/lib/customer-text";
import { dir } from "@/lib/i18n";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { customerLang } from "@/server/lang";
import { getCardByToken } from "@/server/loyalty";
import { DeleteCard } from "./delete-card";
import { KeepCard } from "./keep-card";
import { RememberCard } from "./remember-card";
import { ShopMessages } from "./shop-messages";

export const metadata: Metadata = { title: "بطاقتي", robots: { index: false, follow: false } };

async function Card({ params, searchParams }: PageProps<"/c/[slug]/[token]">) {
  const [{ slug, token }, search] = await Promise.all([params, searchParams]);
  const [card, branding, lang] = await Promise.all([getCardByToken(getPool(), slug, token), getPublicBranding(getPool(), slug), customerLang(search.lang)]);
  if (!card) notFound();
  const t = CUSTOMER_TEXT[lang];
  const kind = card.program?.kind ?? "stamps";
  const required = card.program?.stampsRequired ?? 0;
  // A reward waiting: show a full card; otherwise the progress toward the next one.
  const filled = !required ? 0 : card.rewardsAvailable > 0 ? Math.min(required, card.stamps) : card.stamps % required;
  return (
    <div style={brandStyle(branding)} lang={lang} dir={dir(lang)} className="flex flex-1 flex-col bg-zinc-50">
      <RememberCard slug={slug} token={token} />
      <header className="relative flex flex-col items-center gap-1 border-b border-zinc-200 bg-white px-4 pt-12 pb-4 text-center">
        <LangSwitch lang={lang} className="absolute end-2 top-1 text-brand" />
        <ShopLogo slug={slug} version={branding?.logoVersion ?? null} />
        <span className="font-bold">{card.establishmentName}</span>
        <span className="text-sm text-zinc-600">{t.card[kind]}</span>
      </header>
      <section className="flex flex-1 flex-col items-center gap-6 px-4 py-6 text-center">
        {card.program?.active ? (
          <div className="flex w-full flex-col items-center gap-5 rounded-3xl bg-brand px-5 py-7 text-white">
            <p className="text-lg font-semibold text-balance">{t.cardOffer[kind](required, card.program.reward)}</p>
            {kind === "stamps" ? (
              <ul className="flex flex-wrap justify-center gap-2.5" role="img" aria-label={t.progress(filled, required)}>
                {Array.from({ length: required }, (_, i) => (
                  <li key={i} aria-hidden="true" className={`flex h-11 w-11 items-center justify-center rounded-full ${i < filled ? "bg-white text-brand" : "border-2 border-dashed border-white/50 text-white/40"}`}>
                    <StarIcon size={22} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex w-full max-w-xs flex-col gap-2">
                <p className="text-4xl font-black">{t.pointsBalance(card.stamps)}</p>
                <progress max={required} value={filled} aria-label={t.progress(filled, required)} className="h-3 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-white [&::-webkit-progress-bar]:bg-white/25 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-white" />
                <p className="text-sm">{t.progress(filled, required)}</p>
              </div>
            )}
            <div className="flex flex-col items-center gap-0.5">
              <span className="text-sm">{t.cardCode}</span>
              <span className="font-mono text-3xl font-black tracking-widest" dir="ltr" data-testid="card-code">
                {card.code}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-zinc-700">{t.cardPaused}</p>
        )}
        {card.program?.active && card.rewardsAvailable > 0 && <p className="rounded-xl bg-emerald-50 px-4 py-3 font-semibold text-emerald-800">{t.rewardsReady(card.rewardsAvailable)}</p>}
        {card.pending > 0 && <p className="text-sm text-zinc-700">{t.pendingOrders[kind](card.pending)}</p>}
        <ShopMessages slug={slug} token={token} shop={card.establishmentName} vapidPublicKey={process.env.VAPID_PUBLIC_KEY ?? null} lang={lang} />
        <KeepCard lang={lang} shop={card.establishmentName} />
        <DeleteCard slug={slug} token={token} lang={lang} />
      </section>
      <footer className="flex justify-center gap-6 p-4">
        <Link href={`/m/${card.establishmentSlug}`} className="btn-link inline-flex min-h-11 items-center">
          {t.browseMenu}
        </Link>
        <Link href="/privacy" className="btn-link inline-flex min-h-11 items-center">
          {t.privacy}
        </Link>
      </footer>
    </div>
  );
}

export default function CardPage(props: PageProps<"/c/[slug]/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-1 flex-col">
      <Suspense fallback={<p className="p-6 text-center text-zinc-600">جارٍ التحميل… Loading…</p>}>
        <Card {...props} />
      </Suspense>
    </main>
  );
}
