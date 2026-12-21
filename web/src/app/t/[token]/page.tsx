import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ShopLogo } from "@/components/shop-logo";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { getCustomerTicket } from "@/server/tickets";
import { TicketLive } from "./ticket-live";

export const metadata: Metadata = { title: "طلبك", robots: { index: false, follow: false } };

async function Ticket({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ticket = await getCustomerTicket(getPool(), token);
  if (!ticket) notFound();
  const branding = await getPublicBranding(getPool(), ticket.establishmentSlug);
  return (
    <div style={brandStyle(branding)} className="flex flex-1 flex-col">
      <link rel="manifest" href={`/t/${token}/manifest.webmanifest`} />
      <header className="flex flex-col items-center gap-1 border-b border-zinc-200 bg-white p-4 text-center">
        <ShopLogo slug={ticket.establishmentSlug} version={branding?.logoVersion ?? null} />
        <span className="font-bold">{ticket.establishmentName}</span>
        <span className="text-sm text-zinc-500">{ticket.branchName}</span>
        {ticket.branchMapsUrl?.startsWith("https://") && (
          <a
            href={ticket.branchMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-link inline-flex min-h-11 items-center"
          >
            موقع الفرع على الخريطة
          </a>
        )}
      </header>
      <TicketLive
        token={token}
        number={ticket.number}
        initialStatus={ticket.status}
        initialComing={ticket.coming}
        initialRating={{ canRate: ticket.canRate, rated: ticket.rated, googleReviewUrl: ticket.googleReviewUrl }}
        vapidPublicKey={process.env.VAPID_PUBLIC_KEY ?? null}
        loyalty={ticket.loyalty && { slug: ticket.establishmentSlug, program: ticket.loyalty }}
      />
      <footer className="p-4 text-center">
        <Link href={`/m/${ticket.establishmentSlug}`} className="btn-link inline-flex min-h-11 items-center">
          تصفّح المنيو
        </Link>
      </footer>
    </div>
  );
}

export default function TicketPage({ params }: PageProps<"/t/[token]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-1 flex-col">
      <Suspense fallback={<p className="p-6 text-center text-zinc-500">جارٍ التحميل…</p>}>
        <Ticket params={params} />
      </Suspense>
    </main>
  );
}
