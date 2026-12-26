import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { DashPage } from "@/components/dash-page";
import { QrCard } from "@/components/qr-card";
import { chooseBranch } from "@/server/branch-choice";
import { getBranchSettings } from "@/server/branch-settings";
import { getPublicBranding } from "@/server/branding";
import { requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { appUrl } from "@/server/http";
import { listTables } from "@/server/tables";
import { PrintButton } from "../../menu/qr/print-button";

export const metadata: Metadata = { title: "طباعة باركود الطاولات" };

async function Cards({ searchParams }: PageProps<"/dashboard/tables/print">) {
  const [auth, { branch }] = await Promise.all([requireManager(), searchParams]);
  const { current } = await chooseBranch(auth, branch);
  if (!current) return <p>لا يوجد فرع متاح لحسابك.</p>;
  const { establishmentId, establishmentSlug: slug, establishmentName: shop } = auth.active;
  const [tables, settings, branding] = await Promise.all([
    listTables(getPool(), establishmentId, current.id),
    getBranchSettings(getPool(), establishmentId, current.id),
    getPublicBranding(getPool(), slug),
  ]);
  const orders = settings?.ordersEnabled && settings.orderTypes.includes("table");
  const cards = await Promise.all(tables.map(async (t) => ({ ...t, qr: await QRCode.toDataURL(`${appUrl()}/m/${slug}?t=${t.code}`, { margin: 1, width: 360, errorCorrectionLevel: "M" }) })));
  return (
    <>
      <header className="flex flex-col gap-3 print:hidden">
        <Link href={`/dashboard/tables?branch=${current.id}`} className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start">
          <span aria-hidden="true">→</span> الطاولات
        </Link>
        <h1 className="text-2xl font-bold">باركود طاولات {current.name}</h1>
        <p className="text-zinc-600">تُطبع البطاقات وحدها. قص كل بطاقة وضعها على طاولتها، ولا تبدّل بين الطاولات.</p>
        <PrintButton />
      </header>
      {cards.length === 0 && <p>لم تضف طاولات بعد.</p>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
        {cards.map((t) => (
          <QrCard
            key={t.id}
            shop={shop}
            slug={slug}
            logoVersion={branding?.logoVersion ?? null}
            qr={t.qr}
            title={orders ? "امسح واطلب من طاولتك" : "امسح لتصفح المنيو"}
            en={orders ? "Scan to order from your table" : "Scan for the menu"}
            label={`طاولة ${t.label}`}
          />
        ))}
      </div>
    </>
  );
}

export default function TablePrintPage(props: PageProps<"/dashboard/tables/print">) {
  return (
    <DashPage wide>
      <Cards {...props} />
    </DashPage>
  );
}
