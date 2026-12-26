"use client";

import { useEffect, useState } from "react";

/** Copies a text (a link) to the clipboard and says so. */
export function CopyButton({ text, label = "نسخ الرابط" }: { text: string; label?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("idle"), 2500);
    return () => clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={copy} className="btn-secondary min-h-11 px-3 py-2 text-sm">
        {status === "copied" ? "نُسخ" : label}
      </button>
      <span role="status" className="text-sm text-zinc-600">
        {status === "failed" ? "تعذّر النسخ. حدّد الرابط وانسخه يدوياً." : ""}
      </span>
    </span>
  );
}
