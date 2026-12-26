import Link from "next/link";

/** Picks the branch a page is about, when the person may see more than one. */
export function BranchTabs({ branches, current, path, extra = "" }: { branches: { id: string; name: string }[]; current: string; path: string; extra?: string }) {
  if (branches.length < 2) return null;
  return (
    <nav aria-label="الفرع" className="flex flex-wrap gap-2">
      {branches.map((b) => (
        <Link
          key={b.id}
          href={`${path}?branch=${b.id}${extra}`}
          aria-current={b.id === current ? "true" : undefined}
          className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium ${b.id === current ? "border-brand bg-brand text-white" : "border-zinc-300 bg-white hover:border-brand"}`}
        >
          {b.name}
        </Link>
      ))}
    </nav>
  );
}
