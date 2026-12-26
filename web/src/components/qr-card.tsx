import { ShopLogo } from "./shop-logo";

/** One printed card: the shop, its code, and what scanning it does. Arabic first, English under it for visitors. */
export function QrCard({ shop, slug, logoVersion, qr, title, en, label }: { shop: string; slug: string; logoVersion: number | null; qr: string; title: string; en: string; label?: string }) {
  return (
    <div className="flex break-inside-avoid flex-col items-center gap-2.5 rounded-2xl border border-zinc-300 bg-white p-5 text-center text-black">
      <ShopLogo slug={slug} version={logoVersion} className="h-14 w-14" />
      <p className="text-lg font-bold text-balance">{shop}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
      <img src={qr} alt={`رمز QR: ${title}`} className="h-44 w-44" />
      <p className="font-semibold">{title}</p>
      <p lang="en" dir="ltr" className="text-sm">
        {en}
      </p>
      {label && <p className="rounded-full bg-zinc-100 px-4 py-1 text-lg font-bold">{label}</p>}
    </div>
  );
}
