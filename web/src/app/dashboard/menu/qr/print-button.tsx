"use client";

import { markQrPrintedAction } from "./actions";

/** Opens the browser's print dialog for the cards below. */
export function PrintButton() {
  return (
    <button
      type="button"
      className="btn-primary min-h-11"
      onClick={() => {
        void markQrPrintedAction();
        window.print();
      }}
    >
      طباعة
    </button>
  );
}
