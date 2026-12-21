import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import type { Catalogue } from "@/lib/cart";
import { CURRENCY, formatAmount, formatPrice } from "@/lib/price";
import { branchAddress, listPublicBranches } from "@/server/branch-location";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { ALLERGEN_LABELS, getPublicMenu, type MenuItem } from "@/server/menu";
import { AddToCart, CartProvider } from "./cart";
import { SectionNav } from "./section-nav";

/** One read per request, shared by the page and its title. */
const loadShop = cache(async (slug: string) => {
  const [menu, branding, branches] = await Promise.all([
    getPublicMenu(getPool(), slug),
    getPublicBranding(getPool(), slug),
    listPublicBranches(getPool(), slug),
  ]);
  return { menu, branding, branches };
});

export async function generateMetadata({ params }: PageProps<"/m/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const { menu } = await loadShop(slug);
  if (!menu) return { title: "المنيو" };
  return { title: `منيو ${menu.name}`, description: menu.tagline ?? `منيو ${menu.name}: الأصناف والأسعار.` };
}

/** An add-on price, "+3.00 ر.س": the sign is isolated left-to-right so it stays before the digits. */
function AddonPrice({ price }: { price: string }) {
  return (
    <bdi className="whitespace-nowrap">
      <bdi dir="ltr">+{formatAmount(price)}</bdi> {CURRENCY}
    </bdi>
  );
}

function Item({ item, slug }: { item: MenuItem; slug: string }) {
  const sizes = item.options.filter((o) => o.kind === "size");
  const addons = item.options.filter((o) => o.kind === "addon");
  return (
    <li className="flex gap-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm">
      {item.photoVersion !== null && (
        // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, already resized on upload
        <img
          src={`/api/e/${slug}/items/${item.id}/photo?v=${item.photoVersion}`}
          alt={`صورة ${item.nameAr}`}
          width={112}
          height={112}
          loading="lazy"
          decoding="async"
          className={`h-24 w-24 shrink-0 rounded-xl bg-zinc-100 object-cover sm:h-28 sm:w-28 ${item.soldOut ? "grayscale" : ""}`}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex min-w-0 flex-col">
            <span className="font-semibold text-zinc-900">{item.nameAr}</span>
            {item.nameEn && (
              <span dir="ltr" className="text-sm font-normal text-zinc-600 rtl:text-right">
                {item.nameEn}
              </span>
            )}
          </h3>
          {/* Sold out: a muted price (not a faded card) keeps every text readable. */}
          <span className={`shrink-0 font-bold whitespace-nowrap ${item.soldOut ? "text-zinc-600" : "text-brand"}`}>
            {formatPrice(item.price)}
          </span>
        </div>
        {item.descriptionAr && <p className="text-sm leading-relaxed text-zinc-700">{item.descriptionAr}</p>}
        {sizes.length > 0 && (
          <ul className="flex flex-wrap gap-2 text-sm" aria-label="الأحجام">
            {sizes.map((o) => (
              <li key={o.id} className="rounded-full bg-zinc-100 px-3 py-0.5 text-zinc-800">
                {o.nameAr} <bdi className="font-semibold whitespace-nowrap">{formatPrice(o.price)}</bdi>
              </li>
            ))}
          </ul>
        )}
        {addons.length > 0 && (
          <p className="text-sm text-zinc-700">
            إضافات:{" "}
            {addons.map((o, i) => (
              <span key={o.id}>
                {i > 0 && "، "}
                {o.nameAr} <AddonPrice price={o.price} />
              </span>
            ))}
          </p>
        )}
        <div className="mt-auto flex items-end justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-xs text-zinc-600">
            {item.soldOut && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">نفد اليوم</span>}
            {item.calories !== null && <span>{item.calories} سعرة</span>}
            {item.allergens.length > 0 && <span>يحتوي: {item.allergens.map((a) => ALLERGEN_LABELS[a]).join("، ")}</span>}
          </div>
          {!item.soldOut && <AddToCart itemId={item.id} name={item.nameAr} />}
        </div>
      </div>
    </li>
  );
}

async function PublicMenu({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { menu, branding, branches } = await loadShop(slug);
  if (!menu) notFound();
  // Only branches the owner gave a place for: a name alone tells the customer nothing new.
  const places = branches.map((branch) => ({ ...branch, address: branchAddress(branch) })).filter((branch) => branch.address !== null || branch.mapsUrl !== null);
  const logoVersion = branding?.logoVersion ?? null;
  // What the cart may hold: the items that can be ordered now, with today's prices.
  const catalogue: Catalogue = {};
  for (const section of menu.sections) {
    for (const item of section.items) {
      if (item.soldOut) continue;
      const option = (o: (typeof item.options)[number]) => ({ id: o.id, name: o.nameAr, price: o.price });
      catalogue[item.id] = {
        name: item.nameAr,
        price: item.price,
        sizes: item.options.filter((o) => o.kind === "size").map(option),
        addons: item.options.filter((o) => o.kind === "addon").map(option),
      };
    }
  }

  return (
    <div style={brandStyle(branding)} className="flex flex-1 flex-col bg-zinc-50">
      <CartProvider slug={slug} catalogue={catalogue}>
      {/* The shop's own colour, logo and tagline. White text on the brand colour is checked for contrast when the colour is saved. */}
      <header className="relative overflow-hidden bg-brand text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_-10%,rgb(255_255_255/0.22),transparent_45%),radial-gradient(circle_at_95%_120%,rgb(0_0_0/0.18),transparent_50%)]"
        />
        <div className="relative mx-auto flex max-w-3xl flex-col items-center gap-3 px-4 pt-10 pb-9 text-center">
          {logoVersion !== null ? (
            // eslint-disable-next-line @next/next/no-img-element -- a small logo from our own route, already resized on upload
            <img
              src={`/api/e/${slug}/logo?v=${logoVersion}`}
              alt=""
              width={96}
              height={96}
              className="h-24 w-24 rounded-3xl bg-white object-contain p-2 shadow-lg ring-4 ring-white/25"
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex h-24 w-24 items-center justify-center rounded-3xl bg-white text-4xl font-bold text-brand shadow-lg ring-4 ring-white/25"
            >
              {[...menu.name.trim()][0]}
            </span>
          )}
          <h1 className="text-3xl leading-tight font-bold text-balance sm:text-4xl">{menu.name}</h1>
          {menu.tagline && <p className="max-w-md text-base leading-relaxed text-pretty">{menu.tagline}</p>}
        </div>
      </header>

      {menu.sections.length > 1 && <SectionNav sections={menu.sections.map((s) => ({ id: s.id, name: s.nameAr }))} />}

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-6">
        {menu.sections.length === 0 && (
          <p className="rounded-2xl border border-zinc-200 bg-white p-6 text-center text-zinc-700">المنيو قيد التجهيز.</p>
        )}

        {menu.sections.map((section) => (
          <section key={section.id} id={`s-${section.id}`} aria-labelledby={`h-${section.id}`}>
            <div className="mb-3 flex items-baseline gap-2">
              <span aria-hidden="true" className="h-5 w-1.5 shrink-0 self-center rounded-full bg-brand" />
              <h2 id={`h-${section.id}`} className="text-xl font-bold text-zinc-900">
                {section.nameAr}
              </h2>
              {section.nameEn && (
                <span dir="ltr" className="text-sm text-zinc-600">
                  {section.nameEn}
                </span>
              )}
            </div>
            <ul className="grid gap-3 md:grid-cols-2">
              {section.items.map((item) => (
                <Item key={item.id} item={item} slug={slug} />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <footer className="border-t border-zinc-200 bg-white">
        {places.length > 0 && (
          <section aria-labelledby="branches-title" className="mx-auto max-w-3xl border-b border-zinc-200 px-4 py-6">
            <h2 id="branches-title" className="mb-3 text-lg font-bold text-zinc-900">
              {places.length === 1 ? "موقعنا" : "فروعنا"}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {places.map((branch) => (
                <li key={branch.id} className="flex flex-col gap-1 rounded-2xl border border-zinc-200 p-3">
                  <span className="font-semibold text-zinc-900">{branch.name}</span>
                  {branch.address && <span className="text-sm leading-relaxed text-zinc-700">{branch.address}</span>}
                  {branch.mapsUrl && (
                    <a
                      href={branch.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center self-start font-medium text-brand underline underline-offset-4"
                    >
                      افتح الموقع في الخرائط
                      <span className="sr-only"> ({branch.name}، يفتح في نافذة جديدة)</span>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-1 px-4 py-6 text-center text-sm text-zinc-600">
          <p>الأسعار بالريال السعودي</p>
          <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">
            الخصوصية
          </Link>
        </div>
      </footer>
      </CartProvider>
    </div>
  );
}

export default function PublicMenuPage({ params }: PageProps<"/m/[slug]">) {
  return (
    <main className="flex w-full flex-1 flex-col">
      <Suspense fallback={<p className="p-4 text-sm text-zinc-500">جارٍ تحميل المنيو…</p>}>
        <PublicMenu params={params} />
      </Suspense>
    </main>
  );
}
