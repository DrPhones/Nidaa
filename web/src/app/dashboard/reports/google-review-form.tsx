"use client";

import { useActionState } from "react";
import type { ActionState } from "@/components/action-form";
import { setGoogleReviewUrlAction } from "./actions";

export function GoogleReviewForm({ current }: { current: string | null }) {
  const [state, action, pending] = useActionState(setGoogleReviewUrlAction, {} as ActionState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="flex min-w-64 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">رابط التقييم في قوقل</span>
        <input
          name="url"
          defaultValue={current ?? ""}
          maxLength={500}
          dir="ltr"
          className="input"
          placeholder="https://g.page/r/…/review"
        />
      </label>
      <button disabled={pending} className="btn-secondary">
        حفظ
      </button>
      {state.message && (
        <p role="status" className={`w-full text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
          {state.message}
        </p>
      )}
    </form>
  );
}
