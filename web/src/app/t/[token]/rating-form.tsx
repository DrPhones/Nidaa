"use client";

import { useState } from "react";
import { StarIcon } from "@/components/icons";
import type { CustomerText } from "@/lib/customer-text";

export type RatingState = { canRate: boolean; rated: boolean; googleReviewUrl: string | null };

/** Asked of every customer after collecting, whatever they choose; the note goes to the owner only. */
export function RatingForm({ token, state, t }: { token: string; state: RatingState; t: CustomerText }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ googleReviewUrl: string | null } | null>(
    state.rated ? { googleReviewUrl: state.googleReviewUrl } : null,
  );

  if (done) {
    return (
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <p className="font-semibold">{t.thanks}</p>
        {done.googleReviewUrl && (
          <a href={done.googleReviewUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            {t.shareGoogle}
          </a>
        )}
      </div>
    );
  }
  if (!state.canRate) return null;

  async function submit() {
    if (stars < 1) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/t/${token}/rating`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stars, comment }),
      });
      if (response.status === 201) {
        setDone((await response.json()) as { googleReviewUrl: string | null });
      } else if (response.status === 409) {
        setDone({ googleReviewUrl: null });
      } else {
        setError(t.ratingFailed);
      }
    } catch {
      setError(t.networkError);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-3">
      <p className="font-semibold">{t.rateQuestion}</p>
      <div role="radiogroup" aria-label={t.rating} className="flex gap-1" dir="ltr">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={t.star(n, t.starWords[n - 1])}
            onClick={() => setStars(n)}
            className={`flex size-11 items-center justify-center ${n <= stars ? "text-amber-500" : "text-zinc-300"}`}
          >
            <StarIcon size={34} />
          </button>
        ))}
      </div>
      <label className="flex w-full flex-col gap-1">
        <span className="text-sm text-zinc-600">{t.rateNote}</span>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={1000}
          rows={3}
          className="input"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button onClick={submit} disabled={stars < 1 || sending} className="btn-primary w-full">
        {t.sendRating}
      </button>
    </div>
  );
}
