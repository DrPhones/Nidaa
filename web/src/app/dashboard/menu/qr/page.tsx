import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { DashPage } from "@/components/dash-page";
import { QrCard } from "@/components/qr-card";
import { normalizeIntegerInput } from "@/lib/digits";
import { getPublicBranding } from "@/server/branding";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { appUrl } from "@/server/http";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "باركود المنيو للطباعة" };

/** At most this many cards on one print run, so the page stays light. */
const MAX_COPIES = 60;

function copies(raw: string | string[] | undefined): number {
  const value = normalizeIntegerInput((Array.isArray(raw) ? raw[0] : raw) ?? "6"); // «٦» counts as 6
  return /^\d{1,3}$/.test(value) ? Math.min(Math.max(Number(value), 1), MAX_COPIES) : 6;
}

async function QrSheet({ searchParams }: PageProps<"/dashboard/menu/qr">) {
  const auth = await requireOwner();
  const { establishmentSlug: slug, establishmentName: shop } = auth.active;
  const count = copies((await searchParams).copies);
  const menuUrl = `${appUrl()}/m/${slug}`;
  const [qr, branding] = await Promise.all([QRCode.toDataURL(menuUrl, { margin: 1, width: 360, errorCorrectionLevel: "M" }), getPublicBranding(getPool(), slug)]);
  return (
    <>
      <header className="flex flex-col gap-3 print:hidden">
        <Link href="/dashboard/menu" className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start">
          <span aria-hidden="true">→</span> المنيو
        </Link>
        <h1 className="text-2xl font-bold">باركود المنيو للطباعة</h1>
        <p className="text-zinc-600">
          للكاونتر والواجهة والأكياس. كل البطاقات تفتح نفس المنيو: <bdi dir="ltr">{menuUrl}</bdi>
        </p>
        <p className="text-zinc-600">
          للطاولات باركود خاص بكل طاولة، تطبعه من{" "}
          <Link href="/dashboard/tables" className="btn-link">
            صفحة الطاولات
          </Link>
          .
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <form className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">عدد البطاقات (حتى {MAX_COPIES})</span>
              <input name="copies" inputMode="numeric" dir="ltr" maxLength={3} defaultValue={count} className="input w-32" />
            </label>
            <button className="btn-secondary min-h-11">عرض</button>
          </form>
          <PrintButton />
        </div>
      </header>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
        {Array.from({ length: count }, (_, i) => (
          <QrCard key={i} shop={shop} slug={slug} logoVersion={branding?.logoVersion ?? null} qr={qr} title="امسح لتصفح المنيو" en="Scan for the menu" />
        ))}
      </div>
    </>
  );
}

export default function MenuQrPage(props: PageProps<"/dashboard/menu/qr">) {
  return (
    <DashPage wide>
      <QrSheet {...props} />
    </DashPage>
  );
}
