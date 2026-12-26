"use client";

import { useState } from "react";
import { CUSTOMER_TEXT } from "@/lib/customer-text";
import type { Lang } from "@/lib/i18n";

/** The customer deletes their card; their browser forgets it too. */
export function DeleteCard({ slug, token, lang }: { slug: string; token: string; lang: Lang }) {
  const t = CUSTOMER_TEXT[lang];
  const [state, setState] = useState<"idle" | "confirm" | "deleted" | "error">("idle");
  if (state === "deleted") return <p className="text-sm text-zinc-600">{t.cardDeleted}</p>;
  if (state === "confirm") {
    return (
      <div className="flex flex-col items-center gap-2">
        <p className="text-sm">{t.deleteCardQuestion}</p>
        <div className="flex gap-2">
          <button
            className="btn-danger min-h-11"
            onClick={async () => {
              const response = await fetch(`/api/c/${slug}/${token}/delete`, { method: "POST" });
              if (response.ok) {
                localStorage.removeItem(`nidaa_card:${slug}`);
                setState("deleted");
              } else {
                setState("error");
              }
            }}
          >
            {t.deleteYes}
          </button>
          <button className="btn-secondary" onClick={() => setState("idle")}>
            {t.back}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <button className="btn-link min-h-11 text-red-700" onClick={() => setState("confirm")}>
        {t.deleteCard}
      </button>
      {state === "error" && (
        <p role="alert" className="text-sm text-red-700">
          {t.deleteFailed}
        </p>
      )}
    </div>
  );
}
