import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ShopLogo } from "@/components/shop-logo";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { ALLERGEN_LABELS, getPublicMenu } from "@/server/menu";

export const metadata: Metadata = { title: "المنيو" };

function formatPrice(price: string): string {
  // "25.50" -> "25.50", "25.00" -> "25"
  return price.endsWith(".00") ? price.slice(0, -3) : price;
}

async function PublicMenu({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [menu, branding] = await Promise.all([getPublicMenu(getPool(), slug), getPublicBranding(getPool(), slug)]);
  if (!menu) notFound();

  return (
    <div style={brandStyle(branding)} className="flex flex-1 flex-col">
      <header className="sticky top-0 z-10 flex flex-col gap-3 border-b border-zinc-200 bg-white/95 px-4 pt-4 pb-2 backdrop-blur">
        <div className="flex items-center gap-3">
          <ShopLogo slug={slug} version={branding?.logoVersion ?? null} />
          <h1 className="text-2xl font-bold">{menu.name}</h1>
        </div>
        {menu.sections.length > 1 && (
          <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
            {menu.sections.map((s) => (
              <a
                key={s.id}
                href={`#s-${s.id}`}
                className="shrink-0 rounded-full border border-zinc-300 px-3 py-1 text-sm whitespace-nowrap"
              >
                {s.nameAr}
              </a>
            ))}
          </nav>
        )}
      </header>

      {menu.sections.length === 0 && <p className="p-4 text-zinc-600">المنيو قيد التجهيز.</p>}

      {menu.sections.map((section) => (
        <section key={section.id} id={`s-${section.id}`} className="scroll-mt-28 px-4 pt-6">
          <h2 className="mb-3 text-lg font-bold">
            {section.nameAr}
            {section.nameEn && <span className="ms-2 text-sm font-normal text-zinc-500">{section.nameEn}</span>}
          </h2>
          <ul className="flex flex-col gap-3">
            {section.items.map((item) => (
              <li
                key={item.id}
                className={`flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4 ${item.soldOut ? "opacity-60" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col">
                    <span className="font-semibold">{item.nameAr}</span>
                    {item.nameEn && (
                      <span dir="ltr" className="text-sm text-zinc-500 rtl:text-right">
                        {item.nameEn}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-bold text-brand">{formatPrice(item.price)} ر.س</span>
                </div>
                {item.descriptionAr && <p className="text-sm text-zinc-700">{item.descriptionAr}</p>}
                {item.options.some((o) => o.kind === "size") && (
                  <ul className="flex flex-wrap gap-2 text-sm" aria-label="الأحجام">
                    {item.options
                      .filter((o) => o.kind === "size")
                      .map((o) => (
                        <li key={o.id} className="rounded-full bg-zinc-100 px-3 py-0.5">
                          {o.nameAr} <span className="font-semibold">{formatPrice(o.price)} ر.س</span>
                        </li>
                      ))}
                  </ul>
                )}
                {item.options.some((o) => o.kind === "addon") && (
                  <p className="text-sm text-zinc-700">
                    إضافات:{" "}
                    {item.options
                      .filter((o) => o.kind === "addon")
                      .map((o, i) => (
                        <span key={o.id}>
                          {i > 0 && "، "}
                          {o.nameAr} <span dir="ltr">+{formatPrice(o.price)}</span> ر.س
                        </span>
                      ))}
                  </p>
                )}
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-500">
                  {item.calories !== null && <span>{item.calories} سعرة</span>}
                  {item.allergens.length > 0 && (
                    <span>يحتوي: {item.allergens.map((a) => ALLERGEN_LABELS[a]).join("، ")}</span>
                  )}
                  {item.soldOut && <span className="font-medium text-amber-700">نفد اليوم</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <footer className="px-4 py-8 text-center text-xs text-zinc-400">الأسعار بالريال السعودي</footer>
    </div>
  );
}

export default function PublicMenuPage({ params }: PageProps<"/m/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <Suspense fallback={<p className="p-4 text-sm text-zinc-500">جارٍ تحميل المنيو…</p>}>
        <PublicMenu params={params} />
      </Suspense>
    </main>
  );
}
