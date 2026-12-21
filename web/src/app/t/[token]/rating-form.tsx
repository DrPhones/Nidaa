"use client";

import { useState } from "react";

export type RatingState = { canRate: boolean; rated: boolean; googleReviewUrl: string | null };

const STAR_LABELS = ["سيئ", "مقبول", "جيد", "جيد جداً", "ممتاز"];

/** Asked of every customer after collecting, whatever they choose; the note goes to the owner only. */
export function RatingForm({ token, state }: { token: string; state: RatingState }) {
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
        <p className="font-semibold">شكراً لتقييمك!</p>
        {done.googleReviewUrl && (
          <a href={done.googleReviewUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            شاركنا رأيك على قوقل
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
        setError("تعذّر إرسال التقييم، حاول مرة أخرى.");
      }
    } catch {
      setError("تعذّر الاتصال، حاول مرة أخرى.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-3">
      <p className="font-semibold">كيف كانت تجربتك؟</p>
      <div role="radiogroup" aria-label="التقييم" className="flex gap-1" dir="ltr">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={`${n} من 5: ${STAR_LABELS[n - 1]}`}
            onClick={() => setStars(n)}
            className={`flex size-11 items-center justify-center text-4xl leading-none ${n <= stars ? "text-amber-400" : "text-zinc-300"}`}
          >
            ★
          </button>
        ))}
      </div>
      <label className="flex w-full flex-col gap-1">
        <span className="text-sm text-zinc-600">ملاحظة للمطعم (اختياري، لا تُنشر)</span>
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
        إرسال التقييم
      </button>
    </div>
  );
}
