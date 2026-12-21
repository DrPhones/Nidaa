"use client";

import { useCallback, useEffect, useState } from "react";

type CardState = { cardUrl: string; stamps: number; pending: number; rewardsAvailable: number };

export const cardStorageKey = (slug: string) => `nidaa_card:${slug}`;

/**
 * The stamp card on the order page. The first time, the customer taps to get
 * a card (no phone number); after that, every order they open in this browser
 * is linked to it and becomes a stamp once collected.
 */
export function LoyaltyBox({
  token,
  slug,
  program,
  collected,
}: {
  token: string;
  slug: string;
  program: { stampsRequired: number; reward: string };
  /** The order has been handed over (live from the order page): its stamp now counts. */
  collected: boolean;
}) {
  const [card, setCard] = useState<CardState | null>(null);
  const [state, setState] = useState<"idle" | "working" | "error" | "not_eligible">("idle");

  const link = useCallback(
    async (cardToken: string | null) => {
      setState("working");
      try {
        const response = await fetch(`/api/t/${token}/card`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cardToken }),
        });
        if (response.status === 404 && cardToken) {
          // The card was deleted: forget it and offer a new one.
          localStorage.removeItem(cardStorageKey(slug));
          setState("idle");
          return;
        }
        if (response.status === 409) {
          setState("not_eligible");
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as CardState & { cardToken: string };
        localStorage.setItem(cardStorageKey(slug), body.cardToken);
        setCard(body);
        setState("idle");
      } catch {
        setState("error");
      }
    },
    [slug, token],
  );

  // A customer who already has a card here: link this order automatically. Linking
  // again is harmless, so the card is read again the moment the order is collected,
  // when its stamp moves from "after collecting" to earned.
  useEffect(() => {
    const saved = localStorage.getItem(cardStorageKey(slug));
    if (!saved) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void link(saved);
    });
    return () => {
      cancelled = true;
    };
  }, [link, slug, collected]);

  if (state === "not_eligible") return null;
  return (
    <section className="flex w-full max-w-sm flex-col items-center gap-2 rounded-2xl border border-zinc-200 bg-white p-4 text-center">
      <p className="font-semibold">بطاقة الأختام</p>
      <p className="text-sm text-zinc-600">
        {program.stampsRequired} أختام = {program.reward}
      </p>
      {card ? (
        <>
          <p className="text-lg font-bold" aria-live="polite">
            {card.stamps} من {program.stampsRequired}
            {card.pending > 0 && (
              <span className="text-sm font-normal text-zinc-500">
                {" "}
                (<bdi dir="ltr">+{card.pending}</bdi> بعد الاستلام)
              </span>
            )}
          </p>
          {card.rewardsAvailable > 0 && <p className="text-emerald-700">لك مكافأة! اعرض بطاقتك على الكاشير.</p>}
          <a href={card.cardUrl} className="btn-link inline-flex min-h-11 items-center">
            عرض بطاقتي
          </a>
        </>
      ) : (
        <>
          <button onClick={() => link(null)} disabled={state === "working"} className="btn-secondary">
            اجمع الأختام (مجاناً، بدون رقم جوال)
          </button>
          <p className="text-xs text-zinc-500">
            بلا اسم ولا رقم، تُحفظ في هذا المتصفح، وتحذفها متى شئت.{" "}
            <a href="/privacy" className="underline">
              الخصوصية
            </a>
          </p>
        </>
      )}
      {state === "error" && (
        <p role="alert" className="text-sm text-red-700">
          تعذّر الاتصال، حاول مرة أخرى.
        </p>
      )}
    </section>
  );
}
