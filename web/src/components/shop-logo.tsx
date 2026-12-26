/** The shop's logo on its customer pages. Decorative: the shop's name is always written next to it. */
export function ShopLogo({ slug, version, className = "h-12 w-12" }: { slug: string; version: number | null; className?: string }) {
  if (version === null) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small logo from our own route, already resized on upload
    <img src={`/api/e/${slug}/logo?v=${version}`} alt="" className={`${className} rounded-lg object-contain`} />
  );
}
