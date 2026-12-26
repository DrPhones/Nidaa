"use client";

import { useTransition } from "react";
import type { Movable } from "@/server/menu-options";
import { moveAction } from "./actions";

/** Two arrows: they work with a thumb, a keyboard and a screen reader alike, where dragging does not. */
export function MoveButtons({ kind, id, name, first, last }: { kind: Movable; id: string; name: string; first: boolean; last: boolean }) {
  const [pending, start] = useTransition();
  const button = "inline-flex h-11 w-11 items-center justify-center rounded-lg text-zinc-700 hover:bg-zinc-100 disabled:opacity-30";
  const arrow = (d: string) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
  if (first && last) return null;
  return (
    <span className="flex shrink-0" aria-busy={pending}>
      <button type="button" disabled={first || pending} aria-label={`ارفع ${name}`} onClick={() => start(() => moveAction(kind, id, "up"))} className={button}>
        {arrow("M6 15l6-6 6 6")}
      </button>
      <button type="button" disabled={last || pending} aria-label={`أنزل ${name}`} onClick={() => start(() => moveAction(kind, id, "down"))} className={button}>
        {arrow("M6 9l6 6 6-6")}
      </button>
    </span>
  );
}
