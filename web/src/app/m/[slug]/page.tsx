import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, cache, type ReactNode } from "react";
import type { Catalogue } from "@/lib/cart";
import { DEFAULT_MENU_STYLE, isMenuLayout, isMenuTheme, type MenuLayout, type MenuStyle } from "@/lib/menu-style";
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

// ---- The parts of an item, shared by every layout ----

/** An add-on price, "+3.00 ر.س": the sign is isolated left-to-right so it stays before the digits. */
function AddonPrice({ price }: { price: string }) {
  return (
    <bdi className="whitespace-nowrap">
      <bdi dir="ltr">+{formatAmount(price)}</bdi> {CURRENCY}
    </bdi>
  );
}

/** Sold out: a muted price (not a faded card) keeps every text readable. */
function Price({ item }: { item: MenuItem }) {
  return <span className={`shrink-0 font-bold whitespace-nowrap ${item.soldOut ? "text-zinc-600" : "text-brand"}`}>{formatPrice(item.price)}</span>;
}

function EnglishName({ item }: { item: MenuItem }) {
  if (!item.nameEn) return null;
  return (
    <span dir="ltr" className="text-sm font-normal text-zinc-600 rtl:text-right">
      {item.nameEn}
    </span>
  );
}

function Sizes({ item }: { item: MenuItem }) {
  const sizes = item.options.filter((o) => o.kind === "size");
  if (sizes.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2 text-sm" aria-label="الأحجام">
      {sizes.map((o) => (
        <li key={o.id} className="rounded-full bg-zinc-100 px-3 py-0.5 text-zinc-800">
          {o.nameAr} <bdi className="font-semibold whitespace-nowrap">{formatPrice(o.price)}</bdi>
        </li>
      ))}
    </ul>
  );
}

function Addons({ item }: { item: MenuItem }) {
  const addons = item.options.filter((o) => o.kind === "addon");
  if (addons.length === 0) return null;
  return (
    <p className="text-sm text-zinc-700">
      إضافات:{" "}
      {addons.map((o, i) => (
        <span key={o.id}>
          {i > 0 && "، "}
          {o.nameAr} <AddonPrice price={o.price} />
        </span>
      ))}
    </p>
  );
}

/** Sold out, calories and allergens: small print under the item. */
function Notes({ item }: { item: MenuItem }) {
  if (!item.soldOut && item.calories === null && item.allergens.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600">
      {item.soldOut && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">نفد اليوم</span>}
      {item.calories !== null && <span>{item.calories} سعرة</span>}
      {item.allergens.length > 0 && <span>يحتوي: {item.allergens.map((a) => ALLERGEN_LABELS[a]).join("، ")}</span>}
    </div>
  );
}

function Photo({ item, slug, width, height, className }: { item: MenuItem; slug: string; width: number; height: number; className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, already resized on upload
    <img
      src={`/api/e/${slug}/items/${item.id}/photo?v=${item.photoVersion}`}
      alt={`صورة ${item.nameAr}`}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      className={`bg-zinc-100 object-cover ${className} ${item.soldOut ? "grayscale" : ""}`}
    />
  );
}

type ItemProps = { item: MenuItem; slug: string };

// ---- Layout: cards ----

function CardItem({ item, slug }: ItemProps) {
  return (
    <li className="flex gap-3 rounded-2xl border border-zinc-200 bg-surface p-3 shadow-sm">
      {item.photoVersion !== null && <Photo item={item} slug={slug} width={112} height={112} className="h-24 w-24 shrink-0 rounded-xl sm:h-28 sm:w-28" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="flex min-w-0 flex-col">
            <span className="font-semibold text-zinc-900">{item.nameAr}</span>
            <EnglishName item={item} />
          </h3>
          <Price item={item} />
        </div>
        {item.descriptionAr && <p className="text-sm leading-relaxed text-zinc-700">{item.descriptionAr}</p>}
        <Sizes item={item} />
        <Addons item={item} />
        <div className="mt-auto flex items-end justify-between gap-2">
          <div className="pb-1">
            <Notes item={item} />
          </div>
          {!item.soldOut && <AddToCart itemId={item.id} name={item.nameAr} />}
        </div>
      </div>
    </li>
  );
}

// ---- Layout: classic list, like a printed menu ----

function ListItem({ item, slug }: ItemProps) {
  // A plain item keeps to two lines: its English name shares the line of the quantity buttons.
  const plain = !item.descriptionAr && item.options.length === 0;
  return (
    <li className="flex items-start gap-3 border-b border-dashed border-zinc-300 py-4 last:border-b-0">
      {item.photoVersion !== null && <Photo item={item} slug={slug} width={64} height={64} className="h-16 w-16 shrink-0 rounded-lg" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <h3 className="font-semibold text-zinc-900">{item.nameAr}</h3>
          {/* The dotted leader of a printed menu, between the name and its price. */}
          <span aria-hidden="true" className="min-w-4 flex-1 -translate-y-1 border-b border-dotted border-zinc-400" />
          <Price item={item} />
        </div>
        {!plain && <EnglishName item={item} />}
        {item.descriptionAr && <p className="text-sm leading-relaxed text-zinc-700">{item.descriptionAr}</p>}
        <Sizes item={item} />
        <Addons item={item} />
        {/* The quantity buttons sit under the name line, so a long name keeps the full width. */}
        <div className="flex items-end justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            {plain && <EnglishName item={item} />}
            <Notes item={item} />
          </div>
          {!item.soldOut && <AddToCart itemId={item.id} name={item.nameAr} />}
        </div>
      </div>
    </li>
  );
}

// ---- Layout: photo grid ----

function PhotoItem({ item, slug }: ItemProps) {
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-surface shadow-sm">
      {item.photoVersion !== null ? (
        <Photo item={item} slug={slug} width={720} height={540} className="aspect-4/3 w-full" />
      ) : (
        // No photo yet: a quiet block in the shop's colour with the item's first letter.
        <div aria-hidden="true" className="flex aspect-4/3 w-full items-center justify-center bg-brand/10 text-4xl font-bold text-brand">
          {[...item.nameAr.trim()][0]}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3 className="flex flex-col">
          <span className="font-semibold text-zinc-900">{item.nameAr}</span>
          <EnglishName item={item} />
        </h3>
        {item.descriptionAr && <p className="line-clamp-3 text-sm leading-relaxed text-zinc-700">{item.descriptionAr}</p>}
        <Sizes item={item} />
        <Addons item={item} />
        <Notes item={item} />
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
          <Price item={item} />
          {!item.soldOut && <AddToCart itemId={item.id} name={item.nameAr} />}
        </div>
      </div>
    </li>
  );
}

const LAYOUTS: Record<MenuLayout, { Item: (props: ItemProps) => ReactNode; list: string; width: string; heading: string }> = {
  cards: { Item: CardItem, list: "grid gap-3 md:grid-cols-2", width: "max-w-3xl", heading: "" },
  list: { Item: ListItem, list: "flex flex-col rounded-2xl border border-zinc-200 bg-surface px-4", width: "max-w-2xl", heading: "justify-center" },
  // One column on the narrowest phones: two would not leave room for the quantity buttons.
  photos: { Item: PhotoItem, list: "grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-3", width: "max-w-4xl", heading: "" },
};

// ---- The top of the page ----

function Logo({ slug, version, name, size }: { slug: string; version: number | null; name: string; size: "large" | "small" }) {
  const box = size === "large" ? "h-24 w-24 rounded-3xl text-4xl" : "h-16 w-16 rounded-2xl text-2xl";
  if (version !== null) {
    // eslint-disable-next-line @next/next/no-img-element -- a small logo from our own route, already resized on upload
    return <img src={`/api/e/${slug}/logo?v=${version}`} alt="" width={96} height={96} className={`${box} shrink-0 bg-white object-contain p-2 shadow-lg ring-4 ring-white/25`} />;
  }
  return (
    <span aria-hidden="true" className={`${box} flex shrink-0 items-center justify-center bg-white font-bold text-shop shadow-lg ring-4 ring-white/25`}>
      {[...name.trim()][0]}
    </span>
  );
}

/** White text on the shop's own colour is checked for contrast when the colour is saved. */
function Hero({ layout, slug, name, tagline, logoVersion }: { layout: MenuLayout; slug: string; name: string; tagline: string | null; logoVersion: number | null }) {
  if (layout === "list") {
    // Classic: a calm top like a printed menu, with a band of the shop's colour.
    return (
      <header className="border-t-8 border-shop bg-surface">
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 px-4 pt-8 pb-7 text-center">
          <Logo slug={slug} version={logoVersion} name={name} size="large" />
          <h1 className="text-3xl leading-tight font-bold text-balance text-zinc-900 sm:text-4xl">{name}</h1>
          {tagline && <p className="max-w-md text-base leading-relaxed text-pretty text-zinc-700">{tagline}</p>}
          <span aria-hidden="true" className="h-1 w-16 rounded-full bg-brand" />
        </div>
      </header>
    );
  }
  const glow = (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_-10%,rgb(255_255_255/0.22),transparent_45%),radial-gradient(circle_at_95%_120%,rgb(0_0_0/0.18),transparent_50%)]"
    />
  );
  if (layout === "photos") {
    // The photos are the show: a compact top that leaves them the screen.
    return (
      <header className="relative overflow-hidden bg-shop text-white">
        {glow}
        <div className="relative mx-auto flex max-w-4xl items-center gap-4 px-4 py-6">
          <Logo slug={slug} version={logoVersion} name={name} size="small" />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-2xl leading-tight font-bold text-balance sm:text-3xl">{name}</h1>
            {tagline && <p className="text-sm leading-relaxed text-pretty sm:text-base">{tagline}</p>}
          </div>
        </div>
      </header>
    );
  }
  return (
    <header className="relative overflow-hidden bg-shop text-white">
      {glow}
      <div className="relative mx-auto flex max-w-3xl flex-col items-center gap-3 px-4 pt-10 pb-9 text-center">
        <Logo slug={slug} version={logoVersion} name={name} size="large" />
        <h1 className="text-3xl leading-tight font-bold text-balance sm:text-4xl">{name}</h1>
        {tagline && <p className="max-w-md text-base leading-relaxed text-pretty">{tagline}</p>}
      </div>
    </header>
  );
}

type Search = Record<string, string | string[] | undefined>;

/** The saved style, unless the address asks to preview another one (`?layout=list&theme=dark`). */
function chosenStyle(saved: MenuStyle, search: Search): { style: MenuStyle; preview: boolean } {
  const style: MenuStyle = {
    layout: isMenuLayout(search.layout) ? search.layout : saved.layout,
    theme: isMenuTheme(search.theme) ? search.theme : saved.theme,
  };
  return { style, preview: style.layout !== saved.layout || style.theme !== saved.theme };
}

async function PublicMenu({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const { menu, branding, branches } = await loadShop(slug);
  if (!menu) notFound();
  const { style, preview } = chosenStyle(branding?.menuStyle ?? DEFAULT_MENU_STYLE, search);
  const { Item, list, width, heading } = LAYOUTS[style.layout];
  // Only branches the owner gave a place for: a name alone tells the customer nothing new.
  const places = branches.map((branch) => ({ ...branch, address: branchAddress(branch) })).filter((branch) => branch.address !== null || branch.mapsUrl !== null);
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
    <div style={brandStyle(branding)} className="menu-shop flex flex-1 flex-col">
      <div className={`flex flex-1 flex-col bg-zinc-50 text-zinc-900 ${style.theme === "dark" ? "menu-dark" : ""}`}>
        <CartProvider slug={slug} catalogue={catalogue}>
          {preview && (
            <p className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900">
              هذه معاينة لشكل آخر للمنيو، ولا يراها عملاؤك حتى تحفظ الشكل من لوحة التحكم.
            </p>
          )}
          <Hero layout={style.layout} slug={slug} name={menu.name} tagline={menu.tagline} logoVersion={branding?.logoVersion ?? null} />

          {menu.sections.length > 1 && <SectionNav width={width} sections={menu.sections.map((s) => ({ id: s.id, name: s.nameAr }))} />}

          <div className={`mx-auto flex w-full ${width} flex-1 flex-col gap-8 px-4 py-6`}>
            {menu.sections.length === 0 && (
              <p className="rounded-2xl border border-zinc-200 bg-surface p-6 text-center text-zinc-700">المنيو قيد التجهيز.</p>
            )}

            {menu.sections.map((section) => (
              <section key={section.id} id={`s-${section.id}`} aria-labelledby={`h-${section.id}`}>
                <div className={`mb-3 flex items-baseline gap-2 ${heading}`}>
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
                <ul className={list}>
                  {section.items.map((item) => (
                    <Item key={item.id} item={item} slug={slug} />
                  ))}
                </ul>
              </section>
            ))}
          </div>

          <footer className="border-t border-zinc-200 bg-surface">
            {places.length > 0 && (
              <section aria-labelledby="branches-title" className={`mx-auto ${width} border-b border-zinc-200 px-4 py-6`}>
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
            <div className={`mx-auto flex ${width} flex-col items-center gap-1 px-4 py-6 text-center text-sm text-zinc-600`}>
              <p>الأسعار بالريال السعودي</p>
              <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">
                الخصوصية
              </Link>
            </div>
          </footer>
        </CartProvider>
      </div>
    </div>
  );
}

export default function PublicMenuPage({ params, searchParams }: PageProps<"/m/[slug]">) {
  return (
    <main className="flex w-full flex-1 flex-col">
      <Suspense fallback={<p className="p-4 text-sm text-zinc-500">جارٍ تحميل المنيو…</p>}>
        <PublicMenu params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
