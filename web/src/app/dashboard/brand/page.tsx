import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { MENU_LAYOUTS, MENU_LAYOUT_LABELS, MENU_THEMES, MENU_THEME_LABELS, type MenuLayout } from "@/lib/menu-style";
import { brandStyle, getBranding } from "@/server/branding";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { removeLogoAction, setBrandColorAction, setMenuStyleAction, setTaglineAction } from "./actions";
import { LogoForm } from "./logo-form";

export const metadata: Metadata = { title: "هوية المنشأة وشكل المنيو" };

const DEFAULT_COLOR = "#0f766e";

/** A small drawing of each layout, so the owner sees the difference before choosing. Decorative. */
function LayoutSketch({ layout }: { layout: MenuLayout }) {
  const line = "h-1.5 rounded-full bg-zinc-300";
  if (layout === "list") {
    return (
      <div aria-hidden="true" className="flex h-20 flex-col justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className={`${line} w-10`} />
            <span className="flex-1 border-b border-dotted border-zinc-400" />
            <span className="h-1.5 w-5 rounded-full bg-brand" />
          </div>
        ))}
      </div>
    );
  }
  if (layout === "photos") {
    return (
      <div aria-hidden="true" className="grid h-20 grid-cols-2 gap-1.5">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white">
            <span className="flex-1 bg-brand/25" />
            <span className={`${line} m-1.5 w-8`} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="flex h-20 flex-col justify-center gap-1.5">
      {[0, 1].map((i) => (
        <div key={i} className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white p-1.5">
          <span className="h-6 w-6 rounded bg-brand/25" />
          <span className={`${line} w-12`} />
          <span className="ms-auto h-1.5 w-5 rounded-full bg-brand" />
        </div>
      ))}
    </div>
  );
}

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
        {/* The key remounts the form after a save, so the field shows the saved text. */}
        <ActionForm action={setTaglineAction} className="flex flex-col gap-3" key={branding.tagline ?? ""}>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">عبارة تظهر تحت اسم المنشأة في المنيو (اختياري)</span>
            <input name="tagline" maxLength={120} defaultValue={branding.tagline ?? ""} placeholder="مثل: قهوة مختصة تُحمَّص كل صباح" className="input" />
          </label>
          <button className="btn-primary self-start">حفظ العبارة</button>
        </ActionForm>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
        <h2 className="font-semibold">اللون</h2>
        <ActionForm action={setBrandColorAction} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">لون المنشأة</span>
            <input type="color" name="color" defaultValue={branding.brandColor ?? DEFAULT_COLOR} className="h-11 w-20" />
          </label>
          <button className="btn-primary">حفظ اللون</button>
        </ActionForm>
        <ActionForm action={setBrandColorAction} className="flex flex-col gap-1">
          <input type="hidden" name="useDefault" value="1" />
          <button className="btn-link inline-flex min-h-11 items-center self-start">الرجوع للون الافتراضي</button>
        </ActionForm>
        <div style={brandStyle(branding)} className="flex items-center gap-3">
          <span className="btn-primary pointer-events-none">مثال زر</span>
          <span className="font-bold text-brand">مثال نص</span>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4" style={brandStyle(branding)}>
        <h2 className="font-semibold">شكل المنيو</h2>
        <p className="text-sm text-zinc-600">اختر الشكل الأقرب لمنشأتك. شعارك وعبارتك ولونك تظهر في كل الأشكال، وتستطيع التغيير متى شئت.</p>
        <ActionForm action={setMenuStyleAction} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">الشكل</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {MENU_LAYOUTS.map((layout) => (
                <div key={layout} className="flex flex-col gap-1">
                  <label className="flex cursor-pointer flex-col gap-2 rounded-xl border-2 border-zinc-200 p-3 has-checked:border-brand has-checked:bg-brand/5">
                    <LayoutSketch layout={layout} />
                    <span className="flex items-center gap-2 font-medium">
                      <input type="radio" name="layout" value={layout} defaultChecked={branding.menuStyle.layout === layout} className="h-5 w-5 accent-brand" />
                      {MENU_LAYOUT_LABELS[layout].name}
                    </span>
                    <span className="text-sm text-zinc-600">{MENU_LAYOUT_LABELS[layout].hint}</span>
                  </label>
                  <Link
                    href={`/m/${slug}?layout=${layout}&theme=${branding.menuStyle.theme}`}
                    target="_blank"
                    className="btn-link inline-flex min-h-11 items-center self-start text-sm"
                  >
                    معاينة «{MENU_LAYOUT_LABELS[layout].name}»
                  </Link>
                </div>
              ))}
            </div>
          </fieldset>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">المظهر</legend>
            <div className="flex flex-wrap gap-3">
              {MENU_THEMES.map((theme) => (
                <div key={theme} className="flex flex-col gap-1">
                  <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border-2 border-zinc-200 px-4 font-medium has-checked:border-brand has-checked:bg-brand/5">
                    <input type="radio" name="theme" value={theme} defaultChecked={branding.menuStyle.theme === theme} className="h-5 w-5 accent-brand" />
                    <span aria-hidden="true" className={`h-5 w-5 rounded-full border border-zinc-300 ${theme === "dark" ? "bg-zinc-900" : "bg-white"}`} />
                    {MENU_THEME_LABELS[theme]}
                  </label>
                  <Link
                    href={`/m/${slug}?layout=${branding.menuStyle.layout}&theme=${theme}`}
                    target="_blank"
                    className="btn-link inline-flex min-h-11 items-center self-start text-sm"
                  >
                    معاينة «{MENU_THEME_LABELS[theme]}»
                  </Link>
                </div>
              ))}
            </div>
          </fieldset>
          <button className="btn-primary self-start">حفظ شكل المنيو</button>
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
