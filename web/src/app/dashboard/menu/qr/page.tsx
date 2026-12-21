import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { Suspense } from "react";
import { requireOwner } from "@/server/dal";
import { appUrl } from "@/server/http";
import { normalizeIntegerInput } from "@/lib/digits";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "باركود المنيو للطباعة" };

/** At most this many table cards on one print run, so the page stays light. */
const MAX_TABLES = 60;

function tableCount(raw: string | string[] | undefined): number {
  const first = Array.isArray(raw) ? raw[0] : raw;
  const value = first === undefined ? undefined : normalizeIntegerInput(first); // «٦» counts as 6
  if (!value || !/^\d{1,3}$/.test(value)) return 0;
  return Math.min(Number(value), MAX_TABLES);
}

function Card({ shop, label, qr }: { shop: string; label: string; qr: string }) {
  return (
    <div className="flex break-inside-avoid flex-col items-center gap-2 rounded-2xl border border-zinc-300 bg-white p-5 text-center">
      <p className="text-lg font-bold">{shop}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
      <img src={qr} alt={`رمز QR لمنيو ${shop}`} className="h-44 w-44" />
      <p className="font-semibold">امسح لتصفح المنيو</p>
      <p className="rounded-full bg-zinc-100 px-3 py-1 text-sm">{label}</p>
    </div>
  );
}

async function QrSheet({ searchParams }: { searchParams: Promise<{ tables?: string | string[] }> }) {
  const auth = await requireOwner();
  const tables = tableCount((await searchParams).tables);
  const menuUrl = `${appUrl()}/m/${auth.active.establishmentSlug}`;
  const qr = await QRCode.toDataURL(menuUrl, { margin: 1, width: 360, errorCorrectionLevel: "M" });
  const shop = auth.active.establishmentName;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3 print:hidden">
        <Link href="/dashboard/menu" className="btn-link inline-flex min-h-11 items-center self-start">
          → المنيو
        </Link>
        <h1 className="text-2xl font-bold">باركود المنيو للطباعة</h1>
        <p className="text-sm text-zinc-600">
          كل البطاقات تفتح نفس صفحة المنيو: <span dir="ltr">{menuUrl}</span>
        </p>
        <p className="text-sm text-zinc-600">اختر عدد الطاولات واضغط «عرض»، ثم «طباعة». تُطبع البطاقات وحدها.</p>
        <div className="flex flex-wrap items-end gap-3">
          <form className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">عدد الطاولات (حتى {MAX_TABLES})</span>
              <input
                name="tables"
                inputMode="numeric"
                dir="ltr"
                maxLength={3}
                defaultValue={tables}
                className="input w-32"
              />
            </label>
            <button className="btn-secondary min-h-11">عرض</button>
          </form>
          <PrintButton />
        </div>
      </header>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
        <Card shop={shop} label="الكاونتر" qr={qr} />
        {Array.from({ length: tables }, (_, i) => (
          <Card key={i} shop={shop} label={`طاولة ${i + 1}`} qr={qr} />
        ))}
      </div>
    </div>
  );
}

export default function MenuQrPage({ searchParams }: PageProps<"/dashboard/menu/qr">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6 print:max-w-none print:p-0">
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <QrSheet searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
