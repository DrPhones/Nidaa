"use client";

import { useActionState } from "react";
import type { ActionState } from "@/components/action-form";
import type { Program } from "@/server/loyalty";
import { saveProgramAction } from "./actions";

export function ProgramForm({ program }: { program: Program | null }) {
  const [state, action, pending] = useActionState(saveProgramAction, {} as ActionState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 rounded-xl border border-zinc-200 bg-white p-4">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">عدد الأختام</span>
        <input
          name="stampsRequired"
          inputMode="numeric"
          dir="ltr"
          maxLength={2}
          required
          defaultValue={program?.stampsRequired ?? 6}
          className="input w-24"
        />
      </label>
      <label className="flex min-w-56 flex-1 flex-col gap-1">
        <span className="text-sm font-medium">المكافأة</span>
        <input name="reward" required maxLength={100} defaultValue={program?.reward ?? ""} className="input" placeholder="قهوة مجاناً" />
      </label>
      <label className="flex items-center gap-2 pb-2.5">
        <input name="active" type="checkbox" defaultChecked={program?.active ?? true} className="h-5 w-5" />
        <span className="text-sm">مفعّل</span>
      </label>
      <button disabled={pending} className="btn-primary">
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
