"use client";

import { useEffect, useState } from "react";

/** Minutes since the order last moved, kept current between refreshes. */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  if (now === null) return <span className="text-sm text-zinc-600">…</span>;
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  return <span className="text-sm whitespace-nowrap text-zinc-600 tabular-nums">{minutes === 0 ? "الآن" : minutes < 60 ? `منذ ${minutes} د` : `منذ ${Math.floor(minutes / 60)} س`}</span>;
}
