import type { ReactNode } from "react";

// Small drawings of the three screen types. Decorative: the caption next to
// each one says what the screen does. Numbers are sample orders.

function Frame({ children }: { children: ReactNode }) {
  return (
    <div aria-hidden="true" className="rounded-xl bg-zinc-800 p-2 ring-1 ring-white/10">
      <div className="flex h-28 flex-col gap-2 rounded-lg bg-zinc-950 p-3 text-xs text-zinc-300 sm:h-36">{children}</div>
    </div>
  );
}

function Kitchen() {
  return (
    <Frame>
      {["125", "126"].map((n) => (
        <div key={n} className="flex items-center justify-between rounded-md bg-white/5 px-2 py-1.5">
          <span className="font-semibold text-white">{n}</span>
          <span className="rounded border border-teal-300/60 px-2 py-0.5 text-teal-200">جاهز</span>
        </div>
      ))}
    </Frame>
  );
}

function Waiting() {
  return (
    <Frame>
      <div className="grid h-full grid-cols-2 gap-2">
        <div className="flex flex-col gap-1 rounded-md bg-white/5 p-2">
          <span className="text-zinc-400">قيد التحضير</span>
          <span className="text-base font-semibold text-white">125 · 126</span>
        </div>
        <div className="flex flex-col gap-1 rounded-md bg-teal-400/15 p-2">
          <span className="text-teal-200">جاهز</span>
          <span className="text-3xl font-bold text-white">124</span>
        </div>
      </div>
    </Frame>
  );
}

// A made-up pattern that only suggests a QR code.
const qr = [
  "1110111",
  "1010101",
  "1110111",
  "0001000",
  "1101011",
  "1001001",
  "1110101",
];

function Counter() {
  return (
    <Frame>
      <div className="flex h-full items-center justify-center gap-4">
        <div className="grid grid-cols-7 gap-0.5 rounded bg-white p-1.5">
          {qr.flatMap((row, r) =>
            [...row].map((c, i) => <span key={`${r}-${i}`} className={`size-2 ${c === "1" ? "bg-zinc-900" : ""}`} />),
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-zinc-400">طلب</span>
          <span className="text-2xl font-bold text-white">127</span>
        </div>
      </div>
    </Frame>
  );
}

export function ScreenSketch({ kind }: { kind: "kitchen" | "waiting" | "counter" }) {
  if (kind === "kitchen") return <Kitchen />;
  if (kind === "waiting") return <Waiting />;
  return <Counter />;
}
