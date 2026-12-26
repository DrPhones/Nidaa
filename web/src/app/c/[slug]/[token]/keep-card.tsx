"use client";

import { useState } from "react";
import { CUSTOMER_TEXT } from "@/lib/customer-text";
import type { Lang } from "@/lib/i18n";

/** The card has no phone number behind it, so its link is the way back: the customer keeps it wherever they like. */
export function KeepCard({ lang, shop }: { lang: Lang; shop: string }) {
  const t = CUSTOMER_TEXT[lang];
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex max-w-xs flex-col items-center gap-2">
      <button
        type="button"
        className="btn-secondary min-h-11"
        onClick={async () => {
          const url = `${location.origin}${location.pathname}`;
          if (navigator.share) {
            try {
              await navigator.share({ title: `${t.card.stamps}: ${shop}`, url });
              return;
            } catch (error) {
              // Closed without choosing: nothing to do. Anything else falls back to copying.
              if (error instanceof DOMException && error.name === "AbortError") return;
            }
          }
          await navigator.clipboard.writeText(url).then(
            () => setCopied(true),
            () => window.prompt(t.cardShare, url),
          );
        }}
      >
        {t.cardShare}
      </button>
      <p role="status" className="text-xs text-pretty text-zinc-600">
        {copied ? t.cardCopied : t.cardKeep}
      </p>
    </div>
  );
}
