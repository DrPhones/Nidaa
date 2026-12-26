"use client";

import { useEffect } from "react";

/** Opens the print window by itself: the page exists only to be printed. */
export function PrintNow() {
  useEffect(() => {
    const timer = setTimeout(() => window.print(), 400);
    return () => clearTimeout(timer);
  }, []);
  return (
    <button type="button" onClick={() => window.print()} className="btn-primary self-center print:hidden">
      اطبع
    </button>
  );
}
