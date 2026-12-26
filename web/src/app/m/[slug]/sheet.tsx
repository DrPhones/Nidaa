"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CloseIcon } from "@/components/icons";

/** A modal sheet: from the bottom on a phone, centred on a wide screen. Escape and a press outside close it. */
export function Sheet({ open, onClose, labelledBy, children }: { open: boolean; onClose: () => void; labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="sheet mx-auto mt-auto mb-0 max-h-[90dvh] w-full max-w-lg overflow-hidden rounded-t-3xl bg-surface p-0 text-zinc-900 shadow-2xl backdrop:bg-black/50 sm:my-auto sm:rounded-3xl"
    >
      {/*
        The sheet scrolls as one piece. A list with its own small scroll window under a fixed footer was squeezed to
        one row on a phone held sideways, and to nothing at very large text.
      */}
      {open && <div className="flex max-h-[90dvh] flex-col overflow-y-auto overscroll-contain">{children}</div>}
    </dialog>
  );
}

export function SheetHeader({ id, title, closeLabel, onClose, onBack }: { id: string; title: string; closeLabel: string; onClose: () => void; onBack?: { label: string; go: () => void } }) {
  return (
    <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-zinc-200 bg-surface px-4 py-2">
      <div className="flex min-w-0 items-center gap-1">
        {onBack && (
          <button type="button" onClick={onBack.go} aria-label={onBack.label} className="-ms-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-zinc-100">
            {/* Points the way back in either direction of writing. */}
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="back-arrow">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        )}
        <h2 id={id} className="min-w-0 text-lg font-bold">
          {title}
        </h2>
      </div>
      <button type="button" onClick={onClose} aria-label={closeLabel} className="-me-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-700 hover:bg-zinc-100">
        <CloseIcon />
      </button>
    </div>
  );
}
