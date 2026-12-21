import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { brandStyle, getBranding } from "@/server/branding";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { removeLogoAction, setBrandColorAction, setMenuStyleAction, setTaglineAction } from "./actions";
import { LogoForm } from "./logo-form";
import { ColorField, StyleFields } from "./pickers";

export const metadata: Metadata = { title: "هوية المنشأة وشكل المنيو" };

const DEFAULT_COLOR = "#0f766e";

async function Brand() {
  const auth = await requireOwner();
  const branding = await getBranding(getPool(), auth.active.establishmentId);
  const slug = auth.active.establishmentSlug;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-bold">هوية المنشأة وشكل المنيو</h1>
        <p className="text-sm text-zinc-600">الشعار والعبارة واللون تظهر للعميل في صفحة المنيو وصفحة طلبه وبطاقة الأختام. شكل المنيو يخص صفحة المنيو.</p>
      </header>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <h2 className="font-semibold">الشعار</h2>
        {branding.logoVersion !== null ? (
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- the shop's own small logo, served by our route */}
            <img src={`/api/e/${slug}/logo?v=${branding.logoVersion}`} alt="الشعار الحالي" className="h-16 w-16 rounded-lg object-contain" />
            <ActionForm action={removeLogoAction} className="flex flex-col gap-1" confirm="حذف الشعار؟">
              <button className="btn-danger min-h-11">حذف الشعار</button>
            </ActionForm>
          </div>
        ) : (
          <p className="text-sm text-zinc-500">لا شعار بعد.</p>
        )}
        <LogoForm />
        <p className="text-xs text-zinc-500">PNG أو JPEG أو WebP. نصغّره تلقائياً إلى 512 بكسل.</p>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <h2 className="font-semibold">العبارة</h2>
        <ActionForm action={setTaglineAction} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">عبارة تظهر تحت اسم المنشأة في المنيو (اختياري)</span>
            {/* The key remounts only the field after a save, so it shows the saved text and the form keeps its confirmation. */}
            <input key={branding.tagline ?? ""} name="tagline" maxLength={120} defaultValue={branding.tagline ?? ""} placeholder="مثل: قهوة مختصة تُحمَّص كل صباح" className="input" />
          </label>
          <button className="btn-primary self-start">حفظ العبارة</button>
        </ActionForm>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <h2 className="font-semibold">اللون</h2>
        <ActionForm action={setBrandColorAction} className="flex flex-col gap-3">
          {/* Remounted when the saved colour changes (a save, or back to the default), so the field starts from it. */}
          <ColorField key={branding.brandColor ?? DEFAULT_COLOR} initial={branding.brandColor ?? DEFAULT_COLOR} />
        </ActionForm>
        <ActionForm action={setBrandColorAction} className="flex flex-col gap-1">
          <input type="hidden" name="useDefault" value="1" />
          <button className="btn-link inline-flex min-h-11 items-center self-start">الرجوع للون الافتراضي</button>
        </ActionForm>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <h2 className="font-semibold">شكل المنيو</h2>
        <p className="text-sm text-zinc-600">اختر الشكل الأقرب لمنشأتك. شعارك وعبارتك ولونك تظهر في كل الأشكال، وتستطيع التغيير متى شئت.</p>
        <ActionForm action={setMenuStyleAction} className="flex flex-col gap-4">
          <StyleFields slug={slug} initial={branding.menuStyle} sketchStyle={brandStyle(branding)} />
        </ActionForm>
      </section>

      <Link href={`/m/${slug}`} className="btn-link inline-flex min-h-11 items-center self-start" target="_blank">
        معاينة صفحة المنيو
      </Link>
    </div>
  );
}

export default function BrandPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Brand />
      </Suspense>
    </main>
  );
}
