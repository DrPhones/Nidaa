"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { createPromoAction } from "./actions";

export function PromoForm() {
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  return (
    <ActionForm action={createPromoAction} className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الكود</span>
          <input name="code" required dir="ltr" maxLength={20} autoCapitalize="characters" autoCorrect="off" spellCheck={false} className="input w-40 uppercase" placeholder="SAVE10" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">نوع الخصم</span>
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="input">
            <option value="percent">نسبة %</option>
            <option value="amount">مبلغ بالريال</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{kind === "percent" ? "النسبة" : "المبلغ"}</span>
          <input name="value" required inputMode="decimal" dir="ltr" maxLength={9} className="input w-28 text-center" placeholder={kind === "percent" ? "10" : "5"} />
        </label>
      </div>
      <details>
        <summary className="btn-link flex min-h-11 cursor-pointer items-center">شروط اختيارية</summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">أقل مبلغ للطلب</span>
            <input name="minTotal" inputMode="decimal" dir="ltr" maxLength={9} className="input w-32 text-center" />
          </label>
          {kind === "percent" && (
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">أعلى خصم بالريال</span>
              <input name="maxDiscount" inputMode="decimal" dir="ltr" maxLength={9} className="input w-32 text-center" />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">آخر يوم</span>
            <input name="endsOn" type="date" dir="ltr" className="input w-44" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">عدد مرات الاستخدام</span>
            <input name="maxUses" inputMode="numeric" dir="ltr" maxLength={6} className="input w-32 text-center" />
          </label>
        </div>
      </details>
      <button className="btn-primary min-h-11 self-start">أنشئ الكود</button>
    </ActionForm>
  );
}
