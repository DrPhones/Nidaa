"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { matchesSearch } from "@/lib/arabic-search";
import { useMenu } from "./cart";

const Query = createContext<{ query: string; setQuery: (query: string) => void; matches: (text: string) => boolean }>({ query: "", setQuery: () => {}, matches: () => true });

/** Filters the server-rendered menu in place. `index` holds every item's words, already folded for search. */
export function MenuSearch({ index, width, children }: { index: string[]; width: string; children: ReactNode }) {
  const { t } = useMenu();
  const [query, setQuery] = useState("");
  const value = useMemo(() => ({ query, setQuery, matches: (text: string) => query.trim() === "" || matchesSearch(text, query) }), [query]);
  const found = query.trim() === "" ? index.length : index.filter((text) => matchesSearch(text, query)).length;
  return (
    <Query.Provider value={value}>
      {/* A handful of items needs no search. */}
      {index.length > 8 && (
        <div className={`mx-auto w-full ${width} px-4 pt-4`}>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-zinc-600" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t.search}
              placeholder={t.search}
              className="min-h-12 w-full rounded-2xl border border-zinc-300 bg-surface ps-11 pe-12 text-base text-zinc-900 placeholder:text-zinc-600 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" aria-label={t.clearSearch} onClick={() => setQuery("")} className="absolute end-0.5 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100">
                <CloseIcon />
              </button>
            )}
          </div>
          <p role="status" className="sr-only">
            {query.trim() ? t.matches(found) : ""}
          </p>
          {found === 0 && <p className="mt-4 rounded-2xl border border-zinc-200 bg-surface p-6 text-center text-zinc-700">{t.noMatch(query.trim())}</p>}
        </div>
      )}
      {children}
    </Query.Provider>
  );
}

/** Shows its content while at least one of `texts` matches the search. */
export function WhenFound({ texts, children }: { texts: string[]; children: ReactNode }) {
  const { matches } = useContext(Query);
  return texts.some(matches) ? children : null;
}

/** Hides the section chips during a search: they would jump to sections that are filtered out. */
export function WhenBrowsing({ children }: { children: ReactNode }) {
  return useContext(Query).query.trim() === "" ? children : null;
}

