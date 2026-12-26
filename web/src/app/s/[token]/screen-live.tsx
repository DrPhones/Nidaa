"use client";

import { useEffect, useRef, useState } from "react";
import { chime, unlockSound } from "@/components/chime";
import { BagIcon, BellIcon, CarIcon, CheckIcon, ClockIcon, TableIcon } from "@/components/icons";
import { ShopLogo } from "@/components/shop-logo";
import { BUSINESS } from "@/lib/business-kind";
import { dir, pick, type Lang } from "@/lib/i18n";
import { STAFF_TEXT, type StaffText } from "@/lib/staff-text";
import type { PublicScreenView } from "@/server/screen-public";

type Ticket = PublicScreenView["tickets"][number];
const LANG_KEY = "screen-lang";
/** Without the branch's own preparation time, an order counts as late after this many minutes. */
const USUAL_MINUTES = 15;

/** The people at the screen choose their language on it, and it stays. */
function useScreenLang(): [Lang, (lang: Lang) => void] {
  const [lang, setLang] = useState<Lang>("ar");
  useEffect(() => {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "en") void Promise.resolve().then(() => setLang("en"));
  }, []);
  return [
    lang,
    (next) => {
      localStorage.setItem(LANG_KEY, next);
      setLang(next);
    },
  ];
}

export function ScreenLive({ token, initial }: { token: string; initial: PublicScreenView }) {
  const [view, setView] = useState<PublicScreenView>(initial);
  const [link, setLink] = useState<"ok" | "offline" | "revoked">("ok");
  const [soundOn, setSoundOn] = useState(false);
  const [lang, setLang] = useScreenLang();
  const [now, setNow] = useState<number | null>(null);
  const t = STAFF_TEXT[lang];
  const known = useRef(new Set(initial.tickets.map((x) => `${x.id}:${x.status === "waiting"}`)));

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      setNow(Date.now());
      try {
        const response = await fetch(`/api/s/${token}`, { cache: "no-store" });
        if (stopped) return;
        if (response.status === 404) return setLink("revoked");
        if (!response.ok) return setLink("offline");
        const next = (await response.json()) as PublicScreenView;
        if (stopped) return;
        // The kitchen hears a new order; the hall hears an order that just became ready.
        const listensFor = next.kind === "kitchen";
        const fresh = next.tickets.filter((x) => !known.current.has(`${x.id}:${x.status === "waiting"}`));
        fresh.forEach((x) => known.current.add(`${x.id}:${x.status === "waiting"}`));
        if (next.kind !== "counter" && fresh.some((x) => (x.status === "waiting") === listensFor)) chime(2);
        setView(next);
        setLink("ok");
      } catch {
        if (!stopped) setLink("offline");
      }
    };
    const timer = setInterval(tick, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [token]);

  const waiting = view.tickets.filter((x) => x.status === "waiting");
  const ready = view.tickets.filter((x) => x.status !== "waiting");
  const color = view.brandColor && /^#[0-9a-f]{6}$/.test(view.brandColor) ? view.brandColor : null;
  const headerButton = "inline-flex min-h-11 items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/20";

  return (
    <div lang={lang} dir={dir(lang)} style={color ? ({ "--color-brand": color } as Record<string, string>) : undefined} className="flex min-h-dvh flex-col bg-zinc-950 text-white">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-3">
        <div className="flex items-center gap-4">
          {view.logo && <ShopLogo slug={view.logo.slug} version={view.logo.version} className="h-12 w-12 bg-white p-1" />}
          <div>
            <h1 className="text-xl font-bold">{view.kind === "kitchen" ? BUSINESS[view.businessKind].station[lang] : view.establishmentName}</h1>
            <p className="text-sm text-zinc-400">
              {view.kind === "kitchen" ? `${view.establishmentName} · ` : ""}
              {view.branchName}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {link !== "ok" && (
            <span role="alert" className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium">
              {link === "offline" ? t.offline : t.revoked}
            </span>
          )}
          {view.kind !== "counter" &&
            (soundOn ? (
              <span className="text-sm text-zinc-400">{t.soundReady}</span>
            ) : (
              <button
                className={headerButton}
                onClick={() => {
                  unlockSound();
                  setSoundOn(true);
                  // Heard at once, so whoever pressed knows the volume is right.
                  setTimeout(() => chime(1), 100);
                }}
              >
                <BellIcon />
                {t.soundOn}
              </button>
            ))}
          <button lang={lang === "ar" ? "en" : "ar"} className={headerButton} onClick={() => setLang(lang === "ar" ? "en" : "ar")}>
            {t.otherLanguage}
          </button>
        </div>
      </header>

      {view.kind === "counter" ? (
        <Counter view={view} t={t} />
      ) : view.kind === "kitchen" ? (
        <main className="flex flex-1 flex-col gap-4 p-4 sm:p-6">
          {ready.length > 0 && <p className="text-zinc-400">{t.readyCount(ready.length)}</p>}
          {waiting.length === 0 ? (
            <p className="m-auto text-3xl text-zinc-400">{t.nothingWaiting}</p>
          ) : (
            <ul className="grid flex-1 content-start gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {waiting.map((x) => (
                <KitchenTicket
                  key={x.id}
                  ticket={x}
                  token={token}
                  lang={lang}
                  t={t}
                  minutes={now === null ? null : Math.max(0, Math.floor((now - x.since) / 60_000))}
                  usual={view.prepMinutes ?? USUAL_MINUTES}
                  onReady={() => setView((v) => ({ ...v, tickets: v.tickets.map((o) => (o.id === x.id ? { ...o, status: "ready" } : o)) }))}
                />
              ))}
            </ul>
          )}
        </main>
      ) : (
        <main className="grid flex-1 grid-cols-1 md:grid-cols-[2fr_3fr]">
          <section className="p-6 lg:p-10">
            <h2 className="mb-6 text-3xl font-bold text-zinc-300 lg:text-4xl">{t.preparing}</h2>
            <ul className="flex flex-wrap gap-x-8 gap-y-5">
              {waiting.map((x) => (
                <li key={x.id} className="text-5xl font-bold text-zinc-400 lg:text-6xl" dir="ltr">
                  {x.number}
                </li>
              ))}
            </ul>
          </section>
          <section aria-live="polite" className="bg-emerald-700 p-6 lg:p-10">
            <h2 className="mb-6 text-3xl font-bold lg:text-4xl">{t.readyToCollect}</h2>
            <ul className="flex flex-wrap gap-5">
              {ready.map((x) => (
                <li key={x.id} className="rounded-3xl bg-white px-7 py-4 text-6xl font-black text-emerald-900 lg:text-8xl" dir="ltr">
                  {x.number}
                </li>
              ))}
            </ul>
          </section>
        </main>
      )}
    </div>
  );
}

function Counter({ view, t }: { view: PublicScreenView; t: StaffText }) {
  if (!view.counter) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
        {view.logo && <ShopLogo slug={view.logo.slug} version={view.logo.version} className="h-32 w-32 rounded-3xl bg-white p-3" />}
        <p className="text-4xl font-bold text-balance">{t.welcome(view.establishmentName)}</p>
      </main>
    );
  }
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <p className="text-3xl font-bold">{t.scan}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
      <img src={view.counter.qrDataUrl} alt={t.qrOf(view.counter.number)} className="h-80 w-80 rounded-3xl bg-white p-3" />
      <p className="text-xl text-zinc-300">
        {t.orderNumber}{" "}
        <span className="text-5xl font-black text-white" dir="ltr">
          {view.counter.number}
        </span>
      </p>
      <p className="max-w-lg text-zinc-300">{t.scanHint}</p>
    </main>
  );
}

function KitchenTicket({ ticket, token, lang, t, minutes, usual, onReady }: { ticket: Ticket; token: string; lang: Lang; t: StaffText; minutes: number | null; usual: number; onReady: () => void }) {
  const [state, setState] = useState<"idle" | "saving" | "failed">("idle");
  const late = minutes !== null && minutes >= usual;
  const veryLate = minutes !== null && minutes >= usual * 1.5;

  async function markReady() {
    setState("saving");
    try {
      const response = await fetch(`/api/s/${token}/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticketId: ticket.id }) });
      if (!response.ok) throw new Error(String(response.status));
      onReady();
    } catch {
      // Said on the order itself: a press that did nothing must never look like one that worked.
      setState("failed");
    }
  }

  const time = ticket.wantedAt && new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).format(ticket.wantedAt);
  return (
    <li className={`flex flex-col gap-3 rounded-2xl bg-zinc-900 p-4 ring-2 ${veryLate ? "ring-red-500" : late ? "ring-amber-400" : "ring-transparent"}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-5xl leading-none font-black" dir="ltr">
          {ticket.number}
        </span>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold tabular-nums ${veryLate ? "bg-red-500 text-white" : late ? "bg-amber-400 text-zinc-950" : "bg-white/10"}`}>
          <ClockIcon size={18} />
          {minutes === null ? "…" : minutes === 0 ? t.justNow : t.minutes(minutes)}
        </span>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-lg text-zinc-300">
        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
          {ticket.orderType === "table" ? <TableIcon /> : ticket.orderType === "car" ? <CarIcon /> : <BagIcon />}
          {ticket.orderType === "table" ? t.table(ticket.tableLabel ?? "") : ticket.orderType === "car" ? t.car : t.pickup}
        </span>
        {ticket.customerName && <span>{ticket.customerName}</span>}
        {time && <span>{t.wantedAt(time)}</span>}
        {ticket.arrived && <span className="rounded-full bg-sky-500 px-3 py-0.5 text-base font-semibold text-zinc-950">{t.arrived}</span>}
      </p>
      {ticket.lines.length > 0 && (
        <ul className="flex flex-col gap-2 border-t border-white/10 pt-3">
          {ticket.lines.map((line, i) => (
            <li key={i} className="flex gap-3 text-xl">
              <span className="min-w-8 font-black text-amber-300 tabular-nums">{line.quantity}×</span>
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{pick(lang, line.nameAr, line.nameEn)}</span>
                {line.options.length > 0 && <span className="text-base text-zinc-300">{line.options.map((o) => pick(lang, o.ar, o.en)).join(lang === "ar" ? "، " : ", ")}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {ticket.note && <p className="rounded-lg bg-amber-300 px-3 py-2 text-lg font-semibold text-zinc-950">{ticket.note}</p>}
      <div className="mt-auto flex flex-col gap-2 pt-1">
        {state === "failed" && (
          <p role="alert" className="text-center font-medium text-red-400">
            {t.readyFailed}
          </p>
        )}
        <button disabled={state === "saving"} onClick={markReady} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xl font-bold hover:bg-emerald-500 disabled:opacity-60">
          <CheckIcon size={24} />
          {state === "saving" ? t.saving : t.ready}
        </button>
      </div>
    </li>
  );
}
