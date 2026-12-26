"use client";

import { useEffect, useRef, useState } from "react";
import { chime, soundUnlocked, unlockSound } from "@/components/chime";
import { BellIcon } from "@/components/icons";

/**
 * Rings when an online order or a table's call arrives, and keeps ringing every
 * 20 seconds while an order waits to be accepted: a silent list on a counter is
 * a customer left waiting.
 */
export function OrderAlert({ waiting, calls }: { waiting: string[]; calls: string[] }) {
  const [soundOn, setSoundOn] = useState(false);
  const known = useRef<Set<string> | null>(null);
  const attention = waiting.length + calls.length;

  useEffect(() => {
    const now = [...waiting, ...calls];
    if (known.current && now.some((id) => !known.current!.has(id))) chime(3);
    known.current = new Set(now);
  }, [waiting, calls]);

  useEffect(() => {
    if (waiting.length === 0) return;
    const timer = setInterval(() => chime(2), 20_000);
    return () => clearInterval(timer);
  }, [waiting.length]);

  // The count in the tab's title is seen from another tab.
  useEffect(() => {
    document.title = attention > 0 ? `(${attention}) الطلبات` : "الطلبات";
  }, [attention]);

  // Any press on the page unlocks sound, so the button is only for those who have not pressed yet.
  useEffect(() => {
    const unlock = () => {
      unlockSound();
      setTimeout(() => setSoundOn(soundUnlocked()), 150);
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  if (soundOn) return null;
  return (
    <button type="button" onClick={() => setTimeout(() => chime(1), 200)} className="btn-secondary inline-flex min-h-11 items-center gap-2 py-2 text-sm">
      <BellIcon />
      فعّل صوت الطلبات الجديدة
    </button>
  );
}
