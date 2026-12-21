"use client";

import { startTransition, useActionState, useState } from "react";
import { STAMPS, arabicCount } from "@/lib/arabic-count";
import { lookupCardAction, redeemAction, type LookupState } from "./actions";

/** «لا أختام بعد»، «ختم واحد من 10»، «3 أختام من 10». */
function stampsLine(stamps: number, required: number | undefined): string {
  const count = stamps === 0 ? "لا أختام بعد" : arabicCount(stamps, STAMPS);
  return required ? `${count} من ${required}` : count;
}

/** The cashier types the code from the customer's card, then gives the reward. */
export function StaffRedeem() {
  const [lookup, lookupFormAction, looking] = useActionState(lookupCardAction, {} as LookupState);
  const [redeem, redeemFormAction, redeeming] = useActionState(redeemAction, {} as LookupState);
  // Whichever the cashier did last is what the card panel shows.
  const [last, setLast] = useState<"lookup" | "redeem">("lookup");
  const current = last === "redeem" ? redeem : lookup;
  const card = current.card;
  const message = current.message;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
      <form
        action={lookupFormAction}
        onSubmit={(event) => {
          // Sent by hand so the typed code stays in the field, found or not.
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setLast("lookup");
          startTransition(() => lookupFormAction(data));
        }}
        className="flex flex-wrap items-end gap-2"
      >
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
        <button disabled={looking} className="btn-secondary min-h-11">
          بحث
        </button>
      </form>
      {message && (
        <p role="status" className={`text-sm ${current.ok ? "text-emerald-700" : "text-zinc-800"}`}>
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
              {stampsLine(card.stamps, card.program?.stampsRequired)}
              {card.pending > 0 ? ` (+${card.pending} بانتظار الاستلام)` : ""}
            </span>
          </div>
          <form action={redeemFormAction} onSubmit={() => setLast("redeem")}>
            <input type="hidden" name="code" value={card.code} />
            <button disabled={redeeming || card.rewardsAvailable < 1} className="btn-primary min-h-11">
              صرف المكافأة{card.program ? `: ${card.program.reward}` : ""}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
