import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PinIcon, TableIcon } from "@/components/icons";
import { LangSwitch } from "@/components/lang-switch";
import { ShopLogo } from "@/components/shop-logo";
import { halalas, formatHalalas } from "@/lib/cart";
import { CUSTOMER_TEXT, type CustomerText } from "@/lib/customer-text";
import { currency, dir, pick, type Lang } from "@/lib/i18n";
import { formatAmount } from "@/lib/price";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { customerLang } from "@/server/lang";
import { getCustomerTicket, type CustomerTicket } from "@/server/tickets";
import { BackToMenu } from "./back-to-menu";
import { TicketLive } from "./ticket-live";

export const metadata: Metadata = { title: "طلبك", robots: { index: false, follow: false } };

async function Ticket({ params, searchParams }: PageProps<"/t/[token]">) {
  const [{ token }, search] = await Promise.all([params, searchParams]);
  const ticket = await getCustomerTicket(getPool(), token);
  if (!ticket) notFound();
  const [branding, lang] = await Promise.all([getPublicBranding(getPool(), ticket.establishmentSlug), customerLang(search.lang, ticket.lang)]);
  const t = CUSTOMER_TEXT[lang];
  return (
    <div style={brandStyle(branding)} lang={lang} dir={dir(lang)} className="flex flex-1 flex-col bg-zinc-50">
      <link rel="manifest" href={`/t/${token}/manifest.webmanifest`} />
      <header className="relative flex flex-col items-center gap-1 border-b border-zinc-200 bg-white px-4 pt-12 pb-4 text-center">
        <LangSwitch lang={lang} className="absolute end-2 top-1 text-brand" />
        <ShopLogo slug={ticket.establishmentSlug} version={branding?.logoVersion ?? null} />
        <span className="font-bold">{ticket.establishmentName}</span>
        <span className="text-sm text-zinc-600">{ticket.branchName}</span>
        {ticket.tableLabel && (
          <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-3 py-1 text-sm font-medium">
            <TableIcon size={18} />
            {t.table(ticket.tableLabel)}
          </span>
        )}
      </header>
      <TicketLive
        token={token}
        lang={lang}
        number={ticket.number}
        online={ticket.online}
        orderType={ticket.orderType}
        initial={{
          status: ticket.status,
          coming: ticket.coming,
          arrived: ticket.arrived,
          paid: ticket.paid,
          expectedAt: ticket.expectedAt?.getTime() ?? null,
          cancelReason: ticket.cancelReason,
          canRate: ticket.canRate,
          rated: ticket.rated,
          googleReviewUrl: ticket.googleReviewUrl,
        }}
        vapidPublicKey={process.env.VAPID_PUBLIC_KEY ?? null}
        loyalty={ticket.loyalty && { slug: ticket.establishmentSlug, program: ticket.loyalty }}
      />
      {ticket.lines.length > 0 && <Summary ticket={ticket} lang={lang} t={t} />}
      <footer className="flex flex-wrap items-center justify-center gap-x-6 p-4 text-center">
        <BackToMenu slug={ticket.establishmentSlug} label={ticket.online ? t.orderAgain : t.browseMenu} />
        {ticket.branchMapsUrl?.startsWith("https://") && (
          <a href={ticket.branchMapsUrl} target="_blank" rel="noopener noreferrer" className="btn-link inline-flex min-h-11 items-center gap-1.5">
            <PinIcon size={18} />
            {t.branchOnMap}
          </a>
        )}
        <Link href="/privacy" className="btn-link inline-flex min-h-11 items-center">
          {t.privacy}
        </Link>
      </footer>
    </div>
  );
}

/** What was ordered, as it was priced when it was sent. */
function Summary({ ticket, lang, t }: { ticket: CustomerTicket; lang: Lang; t: CustomerText }) {
  const money = (amount: string) => `${formatAmount(amount)} ${currency(lang)}`;
  const discounted = halalas(ticket.discount) > 0;
  return (
    <section aria-labelledby="summary" className="mx-4 mb-4 flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
      <h2 id="summary" className="font-bold">
        {t.orderDetails}
      </h2>
      <ul className="flex flex-col gap-2.5">
        {ticket.lines.map((line, i) => (
          <li key={i} className="flex gap-3">
            <span className="min-w-7 font-semibold text-brand tabular-nums">{line.quantity}×</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{pick(lang, line.nameAr, line.nameEn)}</span>
              {line.options.length > 0 && <span className="text-sm text-zinc-600">{line.options.map((o) => pick(lang, o.ar, o.en)).join(lang === "ar" ? "، " : ", ")}</span>}
            </span>
            <bdi className="whitespace-nowrap">{formatHalalas(halalas(line.unitPrice) * line.quantity)}</bdi>
          </li>
        ))}
      </ul>
      {ticket.total !== null && (
        <dl className="flex flex-col gap-1 border-t border-zinc-200 pt-3">
          {discounted && ticket.subtotal !== null && (
            <>
              <div className="flex justify-between gap-3 text-sm">
                <dt>{t.subtotal}</dt>
                <dd>
                  <bdi>{money(ticket.subtotal)}</bdi>
                </dd>
              </div>
              <div className="flex justify-between gap-3 text-sm font-medium text-emerald-700">
                <dt>{t.discount}</dt>
                <dd>
                  <bdi dir="ltr">−{money(ticket.discount)}</bdi>
                </dd>
              </div>
            </>
          )}
          <div className="flex justify-between gap-3 text-lg font-bold">
            <dt>{t.total}</dt>
            <dd>
              <bdi>{money(ticket.total)}</bdi>
            </dd>
          </div>
        </dl>
      )}
      <p className="text-xs text-zinc-600">{t.notInvoice}</p>
    </section>
  );
}

export default function TicketPage(props: PageProps<"/t/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-1 flex-col">
      <Suspense fallback={<p className="p-6 text-center text-zinc-600">جارٍ التحميل… Loading…</p>}>
        <Ticket {...props} />
      </Suspense>
    </main>
  );
}
