"use client";

import Link from "next/link";
import { useActionState } from "react";
import { createTicketAction, type CreateTicketState } from "./actions";

/** An order taken at the counter: its number is enough; the rest helps the preparation screen and the reports. */
export function NewTicketForm({ branchId }: { branchId: string }) {
  const [state, action, pending] = useActionState(createTicketAction, {} as CreateTicketState);
  return (
    <section aria-label="طلب من الكاشير" className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4">
      <form action={action} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="branchId" value={branchId} />
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">رقم الطلب</span>
          <input name="number" required dir="ltr" maxLength={10} inputMode="numeric" defaultValue={state.typed?.number} className="input w-28 text-center text-xl font-bold" />
        </label>
        <label className="flex min-w-36 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">اسم العميل (اختياري)</span>
          <input name="customerName" maxLength={60} defaultValue={state.typed?.customerName} className="input" />
        </label>
        <label className="flex min-w-44 flex-[2] flex-col gap-1">
          <span className="text-sm font-medium">الطلب أو ملاحظة (اختياري)</span>
          <input name="note" maxLength={200} defaultValue={state.typed?.note} className="input" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">المبلغ (اختياري)</span>
          <input name="total" dir="ltr" maxLength={10} inputMode="decimal" defaultValue={state.typed?.total} className="input w-28 text-center" />
        </label>
        <button disabled={pending} className="btn-primary min-h-12">
          {pending ? "جارٍ الإضافة…" : "أضف الطلب"}
        </button>
      </form>
      {state.message && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {state.message}
        </p>
      )}
      {state.ok && state.qrDataUrl && state.link && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl bg-zinc-50 p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
          <img src={state.qrDataUrl} alt={`رمز QR لصفحة الطلب ${state.number}`} className="h-36 w-36 rounded-lg bg-white" />
          <div className="flex flex-col gap-1">
            <span className="text-lg font-bold">
              طلب <bdi>{state.number}</bdi>
            </span>
            <span className="text-sm text-zinc-600">يمسحه العميل ليتابع طلبه ويصله التنبيه.</span>
            <span className="flex flex-wrap gap-x-5">
              <Link href={`/dashboard/tickets/${state.ticketId}/slip`} target="_blank" className="btn-link inline-flex min-h-11 items-center">
                اطبع ورقة الطلب
              </Link>
              <a href={state.link} target="_blank" className="btn-link inline-flex min-h-11 items-center">
                صفحة العميل
              </a>
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
