"use client";

import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { MENU_LAYOUTS, MENU_LAYOUT_LABELS, MENU_THEMES, MENU_THEME_LABELS, type MenuLayout, type MenuStyle } from "@/lib/menu-style";

/** The colour field with a live sample, so the owner judges a colour before saving it. */
export function ColorField({ initial }: { initial: string }) {
  const [color, setColor] = useState(initial);
  const sample = { "--color-brand": color, "--color-brand-dark": `color-mix(in srgb, ${color} 85%, black)` } as CSSProperties;
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">لون المنشأة</span>
          <input type="color" name="color" value={color} onChange={(event) => setColor(event.target.value)} className="h-11 w-20" />
        </label>
        <button className="btn-primary">حفظ اللون</button>
      </div>
      <div style={sample} className="flex items-center gap-3">
        <span className="btn-primary pointer-events-none">مثال زر</span>
        <span className="font-bold text-brand">مثال نص</span>
      </div>
    </>
  );
}

/** A small drawing of each layout, so the owner sees the difference before choosing. Decorative. */
function LayoutSketch({ layout }: { layout: MenuLayout }) {
  const line = "h-1.5 rounded-full bg-zinc-300";
  if (layout === "list") {
    return (
      <div aria-hidden="true" className="flex h-20 flex-col justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className={`${line} w-10`} />
            <span className="flex-1 border-b border-dotted border-zinc-400" />
            <span className="h-1.5 w-5 rounded-full bg-brand" />
          </div>
        ))}
      </div>
    );
  }
  if (layout === "photos") {
    return (
      <div aria-hidden="true" className="grid h-20 grid-cols-2 gap-1.5">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white">
            <span className="flex-1 bg-brand/25" />
            <span className={`${line} m-1.5 w-8`} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="flex h-20 flex-col justify-center gap-1.5">
      {[0, 1].map((i) => (
        <div key={i} className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white p-1.5">
          <span className="h-6 w-6 rounded bg-brand/25" />
          <span className={`${line} w-12`} />
          <span className="ms-auto h-1.5 w-5 rounded-full bg-brand" />
        </div>
      ))}
    </div>
  );
}

/**
 * The layout and the look of the menu page. The preview link always shows
 * what is marked now, saved or not, so the owner sees a choice before keeping it.
 * `sketchStyle` carries the shop's colour for the drawings only.
 */
export function StyleFields({ slug, initial, sketchStyle }: { slug: string; initial: MenuStyle; sketchStyle?: Record<string, string> }) {
  const [layout, setLayout] = useState(initial.layout);
  const [theme, setTheme] = useState(initial.theme);
  const choice = "cursor-pointer rounded-xl border-2 border-zinc-200 has-checked:border-brand has-checked:bg-brand/5";
  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">الشكل</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {MENU_LAYOUTS.map((value) => (
            <label key={value} className={`${choice} flex flex-col gap-2 p-3`}>
              <div style={sketchStyle}>
                <LayoutSketch layout={value} />
              </div>
              <span className="flex items-center gap-2 font-medium">
                <input type="radio" name="layout" value={value} checked={layout === value} onChange={() => setLayout(value)} className="h-5 w-5 accent-brand" />
                {MENU_LAYOUT_LABELS[value].name}
              </span>
              <span className="text-sm text-zinc-600">{MENU_LAYOUT_LABELS[value].hint}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">المظهر</legend>
        <div className="flex flex-wrap gap-3">
          {MENU_THEMES.map((value) => (
            <label key={value} className={`${choice} flex min-h-12 items-center gap-2 px-4 font-medium`}>
              <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => setTheme(value)} className="h-5 w-5 accent-brand" />
              <span aria-hidden="true" className={`h-5 w-5 rounded-full border border-zinc-300 ${value === "dark" ? "bg-zinc-900" : "bg-white"}`} />
              {MENU_THEME_LABELS[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button className="btn-primary">حفظ شكل المنيو</button>
        <Link href={`/m/${slug}?layout=${layout}&theme=${theme}`} target="_blank" className="btn-link inline-flex min-h-11 items-center">
          معاينة «{MENU_LAYOUT_LABELS[layout].name}، {MENU_THEME_LABELS[theme]}» قبل الحفظ
        </Link>
      </div>
    </>
  );
}
