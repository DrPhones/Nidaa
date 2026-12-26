import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { getPool } from "@/server/db/pool";
import { DEMO_SHOPS, type DemoKey } from "@/server/demo/data";
import { demoLinks, resetDemo } from "@/server/demo/seed";
import { appUrl } from "@/server/http";
import { enterDemoAction } from "./actions";

export const metadata: Metadata = {
  title: "جرّب نسخة العرض",
  description: "نسخة مطعم ونسخة كوفي ببيانات تجريبية: المنيو، والطلب من الطاولة، وشاشة المطبخ، ولوحة المالك.",
};
// The codes carry this server's address, which is known when a request comes.
export const dynamic = "force-dynamic";

const ABOUT: Record<DemoKey, { title: string; points: string[] }> = {
  restaurant: {
    title: "نسخة المطعم",
    points: ["درجة الاستواء والطبق الجانبي لكل طبق", "14 طاولة، كل طاولة بباركودها", "فرعان، ونقاط على قيمة الفاتورة"],
  },
  cafe: {
    title: "نسخة الكوفي",
    points: ["نوع الحليب والمحصول والسكر لكل كوب", "الطلب للسيارة وزر «وصلت»", "ختم لكل طلب، والسابع مجاناً"],
  },
};

async function Shop({ id }: { id: DemoKey }) {
  // Built on the first visit and freshened when nobody has used it for a while, so its links always open a living shop.
  await resetDemo(getPool(), id, { onlyIfStale: true });
  const shop = DEMO_SHOPS[id];
  const links = demoLinks(id);
  const qr = await QRCode.toDataURL(`${appUrl()}${links.table}`, { margin: 1, width: 320, errorCorrectionLevel: "M" });
  const open = "btn-secondary inline-flex min-h-12 items-center justify-center text-center";
  return (
    <section id={shop.slug} aria-labelledby={`${id}-title`} style={{ "--color-brand": shop.color, "--color-brand-dark": shop.color } as Record<string, string>} className="flex flex-col gap-6 rounded-3xl border border-zinc-200 bg-white p-5 sm:p-7">
      <div className="flex flex-col gap-2">
        <h2 id={`${id}-title`} className="text-2xl font-bold">
          {ABOUT[id].title}
        </h2>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-zinc-700 marker:text-brand">
          {ABOUT[id].points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-5 rounded-2xl bg-zinc-100 p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
        <img src={qr} alt={`باركود طاولة ${links.tableLabel} في ${ABOUT[id].title}`} className="h-32 w-32 rounded-xl bg-white p-1" />
        <div className="flex min-w-44 flex-1 flex-col gap-1">
          <p className="font-semibold">امسحه بجوالك واطلب من الطاولة {links.tableLabel}</p>
          <p className="text-sm text-zinc-600">وراقب الطلب يصل على شاشة التحضير.</p>
          <Link href={links.table} target="_blank" className="btn-link inline-flex min-h-11 items-center self-start">
            افتحه هنا
          </Link>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Link href={links.menu} target="_blank" className={open}>
          منيو العميل
        </Link>
        <Link href={links.kitchen} target="_blank" className={open}>
          شاشة التحضير
        </Link>
        <Link href={links.waiting} target="_blank" className={open}>
          شاشة الصالة
        </Link>
        <Link href={links.counter} target="_blank" className={open}>
          شاشة أمام العميل
        </Link>
      </div>
      <div className="grid gap-2 border-t border-zinc-200 pt-5 sm:grid-cols-2">
        {(["owner", "cashier"] as const).map((role) => (
          <ActionForm key={role} action={enterDemoAction} className="flex flex-col gap-1">
            <input type="hidden" name="shop" value={id} />
            <input type="hidden" name="role" value={role} />
            <button className="btn-primary min-h-12 w-full">{role === "owner" ? "ادخل كمالك" : "ادخل كموظف"}</button>
          </ActionForm>
        ))}
      </div>
    </section>
  );
}

export default function DemoPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 p-4 py-8 sm:p-8">
      <header className="flex flex-col gap-2">
        <Link href="/" className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start">
          <span aria-hidden="true">→</span> الصفحة الرئيسية
        </Link>
        <h1 className="text-3xl font-bold text-balance sm:text-4xl">جرّبه كأنه محلك</h1>
        <p className="max-w-prose text-pretty text-zinc-700">
          محلان ببيانات تجريبية، بلا تسجيل. كل شيء يعمل: اطلب، اقبل الطلب، علّمه جاهزاً، وشاهد التقارير.
        </p>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        {(["restaurant", "cafe"] as const).map((id) => (
          <Suspense key={id} fallback={<div role="status" className="h-[38rem] rounded-3xl bg-zinc-100 motion-safe:animate-pulse"><span className="sr-only">جارٍ التحميل…</span></div>}>
            <Shop id={id} />
          </Suspense>
        ))}
      </div>
    </main>
  );
}
