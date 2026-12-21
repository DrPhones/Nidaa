"use client";

import { useEffect, useRef, useState } from "react";
import { chime, unlockSound } from "@/components/chime";
import type { PublicScreenView } from "@/server/screen-public";

export function ScreenLive({ token, initial }: { token: string; initial: PublicScreenView }) {
  const [view, setView] = useState<PublicScreenView>(initial);
  const [offline, setOffline] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const knownReady = useRef(new Set(initial.tickets.filter((t) => t.status !== "waiting").map((t) => t.id)));

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const response = await fetch(`/api/s/${token}`, { cache: "no-store" });
        if (response.status === 404) {
          if (!stopped) setOffline(true);
          return;
        }
        if (!response.ok) return;
        const next = (await response.json()) as PublicScreenView;
        if (stopped) return;
        const newlyReady = next.tickets.filter((t) => t.status !== "waiting" && !knownReady.current.has(t.id));
        newlyReady.forEach((t) => knownReady.current.add(t.id));
        if (newlyReady.length > 0 && next.kind === "waiting") chime(2);
        setView(next);
        setOffline(false);
      } catch {
        if (!stopped) setOffline(true);
      }
    };
    const timer = setInterval(tick, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [token]);

  async function markReady(ticketId: string) {
    const response = await fetch(`/api/s/${token}/ready`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticketId }),
    });
    if (response.ok) {
      setView((v) => ({ ...v, tickets: v.tickets.map((t) => (t.id === ticketId ? { ...t, status: "ready" } : t)) }));
    }
  }

  const waiting = view.tickets.filter((t) => t.status === "waiting");
  const ready = view.tickets.filter((t) => t.status !== "waiting");

  return (
    <div className="flex min-h-dvh flex-col bg-zinc-950 text-white">
      <header className="flex items-center justify-between gap-4 px-6 py-4">
        <div>
          <h1 className="text-2xl font-bold">{view.establishmentName}</h1>
          <p className="text-zinc-400">
            {view.branchName} · {view.name}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {offline && <span className="rounded bg-red-600 px-2 py-1 text-sm">غير متصل</span>}
          {view.kind === "waiting" && !soundOn && (
            <button
              className="min-h-11 rounded-lg bg-white/10 px-4 py-2 text-sm"
              onClick={() => {
                unlockSound();
                setSoundOn(true);
              }}
            >
              تفعيل الصوت
            </button>
          )}
        </div>
      </header>

      {view.kind === "counter" ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
          {view.counter ? (
            <>
              <p className="text-3xl font-bold">امسح الرمز لتتابع طلبك</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
              <img src={view.counter.qrDataUrl} alt={`رمز QR لطلب ${view.counter.number}`} className="h-80 w-80 rounded-2xl bg-white p-3" />
              <p className="text-xl text-zinc-300">
                طلب رقم{" "}
                <span className="text-5xl font-black text-white" dir="ltr">
                  {view.counter.number}
                </span>
              </p>
              <p className="text-zinc-400">اضغط «نبّهني لما يجهز طلبي» في صفحة طلبك ليوصلك تنبيه على جوالك.</p>
            </>
          ) : (
            <p className="text-4xl font-bold">أهلاً بك في {view.establishmentName}</p>
          )}
        </main>
      ) : view.kind === "kitchen" ? (
        <main className="grid flex-1 gap-4 p-6 sm:grid-cols-2 lg:grid-cols-4">
          {waiting.map((t) => (
            <button
              key={t.id}
              onClick={() => markReady(t.id)}
              className="flex flex-col items-start gap-2 rounded-2xl bg-zinc-800 p-5 text-start hover:bg-zinc-700"
            >
              <span className="text-5xl font-black" dir="ltr">
                {t.number}
              </span>
              {t.customerName && <span className="text-lg">{t.customerName}</span>}
              {t.note && <span className="text-zinc-300">{t.note}</span>}
              <span className="mt-auto rounded-lg bg-emerald-700 px-4 py-2 font-bold">جاهز ✓</span>
            </button>
          ))}
          {waiting.length === 0 && <p className="text-2xl text-zinc-400">لا طلبات قيد التحضير</p>}
        </main>
      ) : (
        <main className="grid flex-1 grid-cols-2 gap-6 p-6">
          <section>
            <h2 className="mb-4 text-3xl font-bold text-zinc-300">قيد التحضير</h2>
            <div className="flex flex-wrap gap-4">
              {waiting.map((t) => (
                <span key={t.id} className="text-5xl font-black text-zinc-400" dir="ltr">
                  {t.number}
                </span>
              ))}
            </div>
          </section>
          <section>
            <h2 className="mb-4 text-3xl font-bold text-emerald-400">جاهز للاستلام</h2>
            <div className="flex flex-wrap gap-4">
              {ready.map((t) => (
                <span key={t.id} className="rounded-2xl bg-emerald-600 px-5 py-3 text-6xl font-black" dir="ltr">
                  {t.number}
                </span>
              ))}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
