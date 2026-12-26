import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, cache, type ReactNode } from "react";
import { PinIcon } from "@/components/icons";
import { LangSwitch } from "@/components/lang-switch";
import { foldForSearch } from "@/lib/arabic-search";
import type { Catalogue } from "@/lib/cart";
import { CUSTOMER_TEXT, type CustomerText } from "@/lib/customer-text";
import { currency, dir, pick, type Lang } from "@/lib/i18n";
import { DEFAULT_MENU_STYLE, isMenuLayout, isMenuTheme, type MenuLayout, type MenuStyle } from "@/lib/menu-style";
import { formatAmount } from "@/lib/price";
import { branchAddress, listPublicBranches } from "@/server/branch-location";
import { brandStyle, getPublicBranding } from "@/server/branding";
import { getPool } from "@/server/db/pool";
import { customerLang } from "@/server/lang";
import { ALLERGEN_LABELS, ALLERGEN_LABELS_EN, BADGE_LABELS, getPublicMenu, type MenuItem } from "@/server/menu";
import { getOrdering } from "@/server/orders";
import { AddToCart, CartProvider, ItemOpener, type ItemDetails } from "./cart";
import { MenuSearch, WhenBrowsing, WhenFound } from "./search";
import { SectionNav } from "./section-nav";
import { ShopBar } from "./shop-bar";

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

/** `photos`: at least one item on this menu has a photo. */
type ItemProps = { item: MenuItem; slug: string; photos: boolean; lang: Lang; t: CustomerText };

const money = (lang: Lang, price: string) => `${formatAmount(price)} ${currency(lang)}`;

/**
 * Sold out: a muted price (not a faded card) keeps every text readable. The
 * price keeps to one line while it fits; in a row narrower than the price
 * itself (very large text on a small phone) it breaks instead of pushing the
 * page sideways.
 */
function Price({ item, lang, t }: ItemProps) {
  const sizes = item.options.some((o) => o.kind === "size");
  return (
    <span className={`max-w-full shrink-0 font-bold ${item.soldOut ? "text-zinc-600" : "text-brand"}`}>
      {sizes && <span className="text-xs font-medium">{t.from} </span>}
      <bdi>{money(lang, item.price)}</bdi>
    </span>
  );
}

/** The name in the reader's language; in Arabic the English name follows it, for guests who know the drink by it. */
function Name({ item, lang }: ItemProps) {
  return (
    <>
      <span className="font-semibold text-zinc-900">{pick(lang, item.nameAr, item.nameEn)}</span>
      {lang === "ar" && item.nameEn && (
        <span dir="ltr" lang="en" className="text-end text-sm font-normal text-zinc-600">
          {item.nameEn}
        </span>
      )}
    </>
  );
}

function Badges({ item, lang }: ItemProps) {
  if (item.badges.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {item.badges.map((badge) => (
        <span key={badge} className="rounded-full bg-brand/10 px-2 py-0.5 text-xs font-medium text-brand">
          {BADGE_LABELS[badge][lang]}
        </span>
      ))}
    </span>
  );
}

/** Calories and allergens in words, for the small print and the item's sheet. */
function facts(item: MenuItem, lang: Lang, t: CustomerText): string[] {
  const labels = lang === "ar" ? ALLERGEN_LABELS : ALLERGEN_LABELS_EN;
  return [...(item.calories !== null ? [t.calories(item.calories)] : []), ...(item.allergens.length > 0 ? [t.contains(item.allergens.map((a) => labels[a]))] : [])];
}

function Notes({ item, lang, t }: ItemProps) {
  const list = facts(item, lang, t);
  if (!item.soldOut && list.length === 0) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600">
      {item.soldOut && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900">{t.soldOut}</span>}
      {list.map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
    </span>
  );
}

const photoUrl = (slug: string, item: MenuItem) => `/api/e/${slug}/items/${item.id}/photo?v=${item.photoVersion}`;

/** Beside the item's name, so it needs no words of its own. */
function Photo({ item, slug, width, height, className }: ItemProps & { width: number; height: number; className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, already resized on upload
    <img
      src={photoUrl(slug, item)}
      alt=""
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      className={`bg-zinc-100 object-cover ${className} ${item.soldOut ? "grayscale" : ""}`}
    />
  );
}

const description = (item: MenuItem, lang: Lang) => (item.descriptionAr || item.descriptionEn ? pick(lang, item.descriptionAr ?? "", item.descriptionEn) || null : null);
const itemName = (item: MenuItem, lang: Lang) => pick(lang, item.nameAr, item.nameEn);

// ---- Layout: cards ----

function CardItem(props: ItemProps) {
  const { item, lang } = props;
  const text = description(item, lang);
  return (
    <li className="flex items-end gap-2 rounded-2xl border border-zinc-200 bg-surface p-3">
      <ItemOpener itemId={item.id} className="flex min-w-0 flex-1 gap-3 self-stretch rounded-xl">
        {item.photoVersion !== null && <Photo {...props} width={112} height={112} className="h-20 w-20 shrink-0 rounded-xl min-[360px]:h-24 min-[360px]:w-24 sm:h-28 sm:w-28" />}
        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="flex min-w-0 flex-col">
            <Name {...props} />
          </span>
          <Badges {...props} />
          {text && <span className="line-clamp-2 text-sm leading-relaxed text-zinc-700">{text}</span>}
          <Notes {...props} />
          <span className="mt-auto flex pt-0.5">
            <Price {...props} />
          </span>
        </span>
      </ItemOpener>
      {!item.soldOut && <AddToCart itemId={item.id} name={itemName(item, lang)} />}
    </li>
  );
}

// ---- Layout: classic list, like a printed menu ----

function ListItem(props: ItemProps) {
  const { item, lang } = props;
  const text = description(item, lang);
  return (
    <li className="flex items-end gap-2 border-b border-dashed border-zinc-300 py-4 last:border-b-0">
      <ItemOpener itemId={item.id} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg">
        {item.photoVersion !== null && <Photo {...props} width={64} height={64} className="h-16 w-16 shrink-0 rounded-lg" />}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="flex max-w-full flex-col">
              <Name {...props} />
            </span>
            {/* The dotted leader of a printed menu, between the name and its price. With no room it gives way and the price drops a line. */}
            <span aria-hidden="true" className="flex-1 -translate-y-1 border-b border-dotted border-zinc-400" />
            <Price {...props} />
          </span>
          <Badges {...props} />
          {text && <span className="line-clamp-2 text-sm leading-relaxed text-zinc-700">{text}</span>}
          <Notes {...props} />
        </span>
      </ItemOpener>
      {!item.soldOut && <AddToCart itemId={item.id} name={itemName(item, lang)} />}
    </li>
  );
}

// ---- Layout: photo grid ----

function PhotoItem(props: ItemProps) {
  const { item, photos, lang } = props;
  const text = description(item, lang);
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-surface">
      <ItemOpener itemId={item.id} className="flex flex-1 flex-col">
        {item.photoVersion !== null ? (
          <Photo {...props} width={720} height={540} className="aspect-4/3 w-full" />
        ) : (
          // No photo yet: the item's first letter on the shop's colour. On a menu that has photos it takes a photo's
          // shape, so the grid stays even; on a menu with none it is a short band, so the page is not a wall of letters.
          <span aria-hidden="true" className={`flex w-full items-center justify-center bg-brand/10 text-2xl font-bold text-brand ${photos ? "aspect-4/3" : "h-16"}`}>
            {[...itemName(item, lang).trim()][0]}
          </span>
        )}
        <span className="flex w-full flex-1 flex-col gap-1.5 px-3 pt-3">
          <span className="flex flex-col">
            <Name {...props} />
          </span>
          <Badges {...props} />
          {text && <span className="line-clamp-2 text-sm leading-relaxed text-zinc-700">{text}</span>}
          <Notes {...props} />
        </span>
      </ItemOpener>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-3 pt-1 pb-3">
        <Price {...props} />
        {!item.soldOut && <AddToCart itemId={item.id} name={itemName(item, lang)} />}
      </div>
    </li>
  );
}

const LAYOUTS: Record<MenuLayout, { Item: (props: ItemProps) => ReactNode; list: string; width: string; heading: string }> = {
  cards: { Item: CardItem, list: "grid grid-cols-1 gap-3 md:grid-cols-2", width: "max-w-3xl", heading: "" },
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
function Hero({ layout, slug, name, tagline, logoVersion, lang }: { layout: MenuLayout; slug: string; name: string; tagline: string | null; logoVersion: number | null; lang: Lang }) {
  if (layout === "list") {
    // Classic: a calm top like a printed menu, with a band of the shop's colour.
    return (
      <header className="relative border-t-8 border-shop bg-surface">
        <LangSwitch lang={lang} className="absolute end-3 top-3 border border-zinc-300 text-zinc-800 hover:border-brand" />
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
        <LangSwitch lang={lang} className="absolute end-3 top-3 z-1 bg-black/20 text-white hover:bg-black/35" />
        <div className="relative mx-auto flex max-w-4xl items-center gap-4 px-4 pt-14 pb-6 sm:py-6">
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
      <LangSwitch lang={lang} className="absolute end-3 top-3 z-1 bg-black/20 text-white hover:bg-black/35" />
      <div className="relative mx-auto flex max-w-3xl flex-col items-center gap-3 px-4 pt-10 pb-9 text-center">
        <Logo slug={slug} version={logoVersion} name={name} size="large" />
        <h1 className="text-3xl leading-tight font-bold text-balance sm:text-4xl">{name}</h1>
        {tagline && <p className="max-w-md text-base leading-relaxed text-pretty">{tagline}</p>}
      </div>
    </header>
  );
}

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);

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
  const [{ menu, branding, branches }, ordering, lang] = await Promise.all([loadShop(slug), getOrdering(getPool(), slug, one(search.t)), customerLang(search.lang)]);
  if (!menu) notFound();
  const t = CUSTOMER_TEXT[lang];
  const { style, preview } = chosenStyle(branding?.menuStyle ?? DEFAULT_MENU_STYLE, search);
  const { Item, list, width, heading } = LAYOUTS[style.layout];

  // The table's branch, the chosen one, or the only one.
  const offered = ordering?.branches ?? [];
  const branchId = ordering?.table?.branchId ?? offered.find((b) => b.id === one(search.b))?.id ?? (offered.length === 1 ? offered[0].id : null);
  const outHere = new Set(offered.find((b) => b.id === branchId)?.soldOut);
  const sections = menu.sections.map((section) => ({ ...section, items: section.items.map((item) => ({ ...item, soldOut: item.soldOut || outHere.has(item.id) })) }));
  const items = sections.flatMap((section) => section.items);
  const photos = items.some((item) => item.photoVersion !== null);
  // Only branches the owner gave a place for: a name alone tells the customer nothing new.
  const places = branches.map((branch) => ({ ...branch, address: branchAddress(branch) })).filter((branch) => branch.address !== null || branch.mapsUrl !== null);

  // What the cart may hold (items that can be ordered now, with today's prices), what an item's sheet shows, and its words for search.
  const catalogue: Catalogue = {};
  const details: ItemDetails = {};
  const words = new Map<string, string>();
  for (const section of sections) {
    for (const item of section.items) {
      const option = (o: { id: string; nameAr: string; nameEn: string | null; price: string }) => ({ id: o.id, name: pick(lang, o.nameAr, o.nameEn), price: o.price });
      details[item.id] = {
        name: itemName(item, lang),
        price: item.price,
        description: description(item, lang),
        photo: item.photoVersion !== null ? photoUrl(slug, item) : null,
        notes: facts(item, lang, t),
        soldOut: item.soldOut,
      };
      words.set(item.id, foldForSearch([item.nameAr, item.nameEn, item.descriptionAr, section.nameAr, section.nameEn].filter(Boolean).join(" ")));
      if (item.soldOut) continue;
      catalogue[item.id] = {
        name: itemName(item, lang),
        price: item.price,
        sizes: item.options.filter((o) => o.kind === "size").map(option),
        addons: item.options.filter((o) => o.kind === "addon").map(option),
        groups: item.groups.map((g) => ({ id: g.id, name: pick(lang, g.nameAr, g.nameEn), required: g.required, max: g.maxChoices, choices: g.choices.map(option) })),
      };
    }
  }

  return (
    <div style={brandStyle(branding)} lang={lang} dir={dir(lang)} className="menu-shop flex flex-1 flex-col">
      <div className={`flex flex-1 flex-col bg-zinc-50 text-zinc-900 ${style.theme === "dark" ? "menu-dark" : ""}`}>
        <CartProvider slug={slug} lang={lang} catalogue={catalogue} details={details} ordering={ordering} branchId={branchId}>
          {preview && <p className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900">{t.previewNotice}</p>}
          <Hero layout={style.layout} slug={slug} name={menu.name} tagline={menu.tagline} logoVersion={branding?.logoVersion ?? null} lang={lang} />
          <ShopBar width={width} />

          <MenuSearch index={items.map((item) => words.get(item.id)!)} width={width}>
            {sections.length > 1 && (
              <WhenBrowsing>
                <div aria-hidden="true" className="h-4" />
                <SectionNav width={width} label={t.sections} sections={sections.map((s) => ({ id: s.id, name: pick(lang, s.nameAr, s.nameEn) }))} />
              </WhenBrowsing>
            )}

            <div className={`mx-auto flex w-full ${width} flex-1 flex-col gap-8 px-4 py-6`}>
              {sections.length === 0 && <p className="rounded-2xl border border-zinc-200 bg-surface p-6 text-center text-zinc-700">{t.emptyMenu}</p>}

              {sections.map((section) => (
                <WhenFound key={section.id} texts={section.items.map((item) => words.get(item.id)!)}>
                  <section id={`s-${section.id}`} aria-labelledby={`h-${section.id}`}>
                    <div className={`mb-3 flex flex-wrap items-baseline gap-x-2 ${heading}`}>
                      <h2 id={`h-${section.id}`} className="text-xl font-bold text-zinc-900">
                        {pick(lang, section.nameAr, section.nameEn)}
                      </h2>
                      {lang === "ar" && section.nameEn && (
                        <span dir="ltr" lang="en" className="text-sm text-zinc-600">
                          {section.nameEn}
                        </span>
                      )}
                    </div>
                    <ul className={list}>
                      {section.items.map((item) => (
                        <WhenFound key={item.id} texts={[words.get(item.id)!]}>
                          <Item item={item} slug={slug} photos={photos} lang={lang} t={t} />
                        </WhenFound>
                      ))}
                    </ul>
                  </section>
                </WhenFound>
              ))}
            </div>
          </MenuSearch>

          <footer className="border-t border-zinc-200 bg-surface">
            {places.length > 0 && (
              <section aria-labelledby="branches-title" className={`mx-auto ${width} border-b border-zinc-200 px-4 py-6`}>
                <h2 id="branches-title" className="mb-3 text-lg font-bold text-zinc-900">
                  {places.length === 1 ? t.ourPlace : t.ourBranches}
                </h2>
                <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                  {places.map((branch) => (
                    <li key={branch.id} className="flex gap-3">
                      <PinIcon size={22} className="mt-0.5 shrink-0 text-brand" />
                      <div className="flex min-w-0 flex-col">
                        <span className="font-semibold text-zinc-900">{branch.name}</span>
                        {branch.address && <span className="text-sm leading-relaxed text-zinc-700">{branch.address}</span>}
                        {branch.mapsUrl && (
                          <a href={branch.mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center self-start font-medium text-brand underline underline-offset-4">
                            {t.openInMaps}
                            <span className="sr-only">
                              {" "}
                              ({branch.name}, {t.newWindow})
                            </span>
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <div className={`mx-auto flex ${width} flex-col items-center gap-1 px-4 py-6 text-center text-sm text-zinc-600`}>
              <p>{t.pricesNote}</p>
              <p className="flex flex-wrap justify-center gap-x-5">
                <Link href="/privacy" className="inline-flex min-h-11 items-center underline underline-offset-4">
                  {t.privacy}
                </Link>
                <Link href="/terms" className="inline-flex min-h-11 items-center underline underline-offset-4">
                  {t.terms}
                </Link>
              </p>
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
      <Suspense fallback={<MenuSkeleton />}>
        <PublicMenu params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

/** The page's shape while it loads, so nothing jumps when the menu arrives. */
function MenuSkeleton() {
  return (
    <div role="status" className="flex flex-1 flex-col motion-safe:animate-pulse">
      <span className="sr-only">جارٍ تحميل المنيو… Loading…</span>
      <div className="h-56 bg-zinc-200" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-6">
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="h-28 rounded-2xl bg-zinc-100" />
        ))}
      </div>
    </div>
  );
}
