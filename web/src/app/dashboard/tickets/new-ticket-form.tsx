"use client";

import { useActionState } from "react";
import { createTicketAction, type CreateTicketState } from "./actions";

export function NewTicketForm({ branchId }: { branchId: string }) {
  const [state, action, pending] = useActionState(createTicketAction, {} as CreateTicketState);
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-4">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="branchId" value={branchId} />
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">رقم الطلب</span>
          <input
            name="number"
            required
            dir="ltr"
            maxLength={10}
            inputMode="numeric"
            defaultValue={state.typed?.number}
            className="input w-28 text-center text-xl font-bold"
            autoFocus
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">اسم العميل (اختياري)</span>
          <input name="customerName" maxLength={60} defaultValue={state.typed?.customerName} className="input w-44" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">ملاحظة (اختياري)</span>
          <input name="note" maxLength={200} defaultValue={state.typed?.note} className="input w-56" />
        </label>
        <button disabled={pending} className="btn-primary">
          {pending ? "…" : "طلب جديد"}
        </button>
      </form>
      {state.message && (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      )}
      {state.ok && state.qrDataUrl && state.link && (
        <div className="flex flex-wrap items-center gap-4 rounded-lg bg-zinc-50 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
          <img src={state.qrDataUrl} alt={`رمز QR لصفحة الطلب ${state.number}`} className="h-40 w-40 bg-white" />
          <div className="flex flex-col gap-1">
            <span className="text-lg font-bold">طلب {state.number}</span>
            <span className="text-sm text-zinc-600">يمسح العميل الرمز ليتابع طلبه ويصله التنبيه.</span>
            <a href={state.link} target="_blank" className="btn-link inline-block break-all py-3" dir="ltr">
              {state.link}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
