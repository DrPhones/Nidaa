"use client";

import { useEffect, useRef, useState } from "react";

/** A section counts as reached once its top is this many px from the top of the window: the page's scroll padding (5rem) plus a little slack. */
const LINE = 96;

/** What ends the hold of a pressed chip: the customer moving the page by hand, or going Back. */
const UNPIN = ["wheel", "touchmove", "keydown", "popstate"] as const;

/**
 * The menu's section chips. They stay at the top while the customer scrolls,
 * and the chip of the section on screen is marked. Without JavaScript they are
 * plain links to each section.
 */
export function SectionNav({ sections, width, label }: { sections: { id: string; name: string }[]; width: string; label: string }) {
  const [active, setActive] = useState<string | null>(sections[0]?.id ?? null);
  const listRef = useRef<HTMLDivElement>(null);
  // A chip the customer pressed stays marked until they scroll by hand: a short page cannot always bring its section to the top.
  const pinned = useRef(false);

  useEffect(() => {
    const targets = sections.map((s) => document.getElementById(`s-${s.id}`)).filter((el): el is HTMLElement => el !== null);
    if (targets.length === 0) return;
    let frame = 0;
    // The section on screen is the last one whose top has passed under the sticky bar.
    // At the end of the page it is the last section, even when the page is too short to bring it up there.
    const update = () => {
      frame = 0;
      if (pinned.current) return;
      const page = document.documentElement;
      const atEnd = window.innerHeight + window.scrollY >= page.scrollHeight - 2;
      let current = targets[0];
      if (atEnd && window.scrollY > 0) current = targets[targets.length - 1];
      else for (const target of targets) if (target.getBoundingClientRect().top <= LINE) current = target;
      setActive(current.id.slice(2));
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    const unpin = () => {
      pinned.current = false;
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    // "popstate": Back after pressing a chip returns the page to where it was, so the pressed chip no longer holds.
    for (const type of UNPIN) window.addEventListener(type, unpin, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      for (const type of UNPIN) window.removeEventListener(type, unpin);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [sections]);

  // Keep the marked chip in view inside the horizontal list, without moving the page.
  useEffect(() => {
    const list = listRef.current;
    const chip = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !chip) return;
    const left = chip.offsetLeft - (list.clientWidth - chip.clientWidth) / 2;
    list.scrollTo({ left, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [active]);

  return (
    // On a short screen (a phone held sideways) the bar scrolls away with the page: stuck, it would take a fifth of the height.
    <nav aria-label={label} className="sticky top-0 z-10 border-b border-zinc-200 bg-surface/95 backdrop-blur [@media(max-height:30rem)]:static">
      {/* The faded edges say the row goes on: a chip cut clean at the edge reads as a broken layout. */}
      <div
        ref={listRef}
        className={`relative mx-auto flex ${width} gap-2 overflow-x-auto px-4 py-2 [scrollbar-width:none] [mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-1rem),transparent)]`}
      >
        {sections.map((s) => {
          const current = s.id === active;
          return (
            <a
              key={s.id}
              href={`#s-${s.id}`}
              aria-current={current ? "true" : undefined}
              onClick={() => {
                pinned.current = true;
                setActive(s.id);
              }}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors ${
                current ? "border-brand bg-brand text-on-brand" : "border-zinc-300 bg-surface text-zinc-800 hover:border-brand"
              }`}
            >
              {s.name}
            </a>
          );
        })}
      </div>
    </nav>
  );
}
