"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { SearchIcon } from "@/components/icons";
import { matchesSearch } from "@/lib/arabic-search";

const Query = createContext("");

/** Finds an item by name in the server-rendered list. `index` holds every item's words, already folded for search. */
export function MenuFilter({ index, children }: { index: string[]; children: ReactNode }) {
  const [query, setQuery] = useState("");
  const found = index.filter((text) => matchesSearch(text, query)).length;
  return (
    <Query.Provider value={query}>
      <label className="relative">
        <span className="sr-only">ابحث عن صنف</span>
        <SearchIcon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-zinc-600" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ابحث عن صنف" className="input min-h-12 ps-10" />
      </label>
      <p role="status" className={query.trim() && found === 0 ? "text-zinc-700" : "sr-only"}>
        {query.trim() ? (found === 0 ? "لا صنف بهذا الاسم." : `النتائج: ${found}`) : ""}
      </p>
      {children}
    </Query.Provider>
  );
}

/** Hidden, not removed, while none of `texts` matches: a form being filled in keeps what was typed. */
export function Shown({ texts, as: Tag = "div", className = "", children }: { texts: string[]; as?: "div" | "li"; className?: string; children: ReactNode }) {
  const query = useContext(Query);
  const hidden = query.trim() !== "" && !texts.some((text) => matchesSearch(text, query));
  // The class goes too: `flex` would win over the `hidden` attribute.
  return (
    <Tag hidden={hidden} className={hidden ? undefined : className}>
      {children}
    </Tag>
  );
}
