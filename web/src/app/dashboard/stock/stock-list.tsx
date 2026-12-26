"use client";

import { useOptimistic, useState, useTransition } from "react";
import { SearchIcon } from "@/components/icons";
import { foldForSearch, matchesSearch } from "@/lib/arabic-search";
import type { StockItem } from "@/server/menu-options";
import { setStockAction } from "./actions";

/** One press per item, with what is out listed first: this page is used in the middle of a rush. */
export function StockList({ items, branchId }: { items: StockItem[]; branchId: string }) {
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [, start] = useTransition();
  const [shown, change] = useOptimistic(items, (list, next: { id: string; soldOut: boolean }) => list.map((i) => (i.id === next.id ? { ...i, soldOut: next.soldOut } : i)));
  const found = shown.filter((i) => matchesSearch(foldForSearch(`${i.nameAr} ${i.sectionName}`), query));
  const out = items.filter((i) => i.soldOut).length;
  const sections = [...new Set(found.map((i) => i.sectionName))];

  function toggle(item: StockItem) {
    const soldOut = !item.soldOut;
    start(async () => {
      change({ id: item.id, soldOut });
      try {
        setProblem(await setStockAction({ itemId: item.id, branchId, soldOut }));
      } catch {
        setProblem("تعذّر الحفظ. تأكد من الاتصال وحاول مرة أخرى.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <label className="relative">
        <span className="sr-only">ابحث عن صنف</span>
        <SearchIcon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-600" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث عن صنف" className="input min-h-12 ps-10" />
      </label>
      <p role="status" className="text-sm text-zinc-700">
        {out === 0 ? "كل الأصناف متوفرة." : `نفد الآن: ${out}`}
      </p>
      {problem && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {problem}
        </p>
      )}
      {found.length === 0 && <p className="text-zinc-600">لا نتائج.</p>}
      {sections.map((section) => (
        <section key={section} className="flex flex-col gap-1">
          <h2 className="font-semibold">{section}</h2>
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {found
              .filter((i) => i.sectionName === section)
              .map((item) => (
                <li key={item.id}>
                  <label className={`flex min-h-13 items-center justify-between gap-3 px-4 py-2 ${item.everywhere ? "" : "cursor-pointer"}`}>
                    <span className="flex min-w-0 flex-col">
                      <span className={item.soldOut ? "text-zinc-600 line-through" : "font-medium"}>{item.nameAr}</span>
                      {item.everywhere && <span className="text-sm text-zinc-600">أوقفه المالك في كل الفروع</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className={`text-sm font-medium ${item.soldOut ? "text-red-700" : "text-emerald-700"}`}>{item.soldOut ? "نافد" : "متوفر"}</span>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={!item.soldOut}
                        disabled={item.everywhere}
                        onChange={() => toggle(item)}
                        aria-label={`${item.nameAr} متوفر`}
                        className="switch"
                      />
                    </span>
                  </label>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
