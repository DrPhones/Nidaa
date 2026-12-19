"use client";

import { useActionState } from "react";
import { lookupCardAction, redeemAction, type LookupState } from "./actions";

/** The cashier types the code from the customer's card, then gives the reward. */
export function StaffRedeem() {
  const [lookup, lookupFormAction, looking] = useActionState(lookupCardAction, {} as LookupState);
  const [redeem, redeemFormAction, redeeming] = useActionState(redeemAction, {} as LookupState);
  const card = redeem.card ?? lookup.card;
  const message = redeem.message ?? lookup.message;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
      <form action={lookupFormAction} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">رمز بطاقة العميل</span>
          <input
            name="code"
            required
            maxLength={8}
            dir="ltr"
            autoComplete="off"
            className="input w-44 font-mono uppercase tracking-widest"
            placeholder="ABCD2345"
          />
        </label>
        <button disabled={looking} className="btn-secondary">
          بحث
        </button>
      </form>
      {message && (
        <p role="status" className={`text-sm ${redeem.ok ? "text-emerald-700" : "text-zinc-800"}`}>
          {message}
        </p>
      )}
      {card && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-50 p-3">
          <div className="flex flex-col">
            <span className="font-mono font-bold" dir="ltr">
              {card.code}
            </span>
            <span className="text-sm text-zinc-600" data-testid="card-stamps">
              {card.stamps} ختم
              {card.program ? ` من ${card.program.stampsRequired}` : ""}
              {card.pending > 0 ? ` (+${card.pending} بانتظار الاستلام)` : ""}
            </span>
          </div>
          <form action={redeemFormAction}>
            <input type="hidden" name="code" value={card.code} />
            <button disabled={redeeming || card.rewardsAvailable < 1} className="btn-primary">
              صرف المكافأة{card.program ? `: ${card.program.reward}` : ""}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
