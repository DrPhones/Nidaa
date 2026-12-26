"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { DAY_NAMES, type WeekHours } from "@/lib/hours";
import { saveHoursAction } from "./actions";

type Day = { on: boolean; from: string; to: string };

export function HoursForm({ branchId, hours }: { branchId: string; hours: WeekHours | null }) {
  const [always, setAlways] = useState(hours === null);
  const [days, setDays] = useState<Day[]>(() => Array.from({ length: 7 }, (_, i) => ({ on: hours ? hours[i] !== null : true, from: hours?.[i]?.open ?? "08:00", to: hours?.[i]?.close ?? "23:00" })));
  const change = (i: number, part: Partial<Day>) => setDays((all) => all.map((d, n) => (n === i ? { ...d, ...part } : d)));
  const copyFirst = () => setDays((all) => all.map(() => ({ ...all[0] })));

  return (
    <ActionForm action={saveHoursAction} className="flex flex-col gap-4">
      <input type="hidden" name="branchId" value={branchId} />
      <fieldset className="flex flex-wrap gap-x-6 gap-y-1">
        <legend className="sr-only">متى يفتح الفرع</legend>
        <label className="flex min-h-11 items-center gap-2">
          <input type="radio" name="mode" value="always" checked={always} onChange={() => setAlways(true)} className="h-5 w-5 accent-brand" />
          مفتوح دائماً
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input type="radio" name="mode" value="hours" checked={!always} onChange={() => setAlways(false)} className="h-5 w-5 accent-brand" />
          أوقات محددة
        </label>
      </fieldset>
      {!always && (
        <>
          <ul className="flex flex-col divide-y divide-zinc-200">
            {days.map((day, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <label className="flex min-h-11 w-32 items-center gap-2 font-medium">
                  <input type="checkbox" name={`open-${i}`} checked={day.on} onChange={(e) => change(i, { on: e.target.checked })} className="h-5 w-5 accent-brand" />
                  {DAY_NAMES.ar[i]}
                </label>
                {day.on ? (
                  <span className="flex items-center gap-2">
                    <input type="time" required name={`from-${i}`} value={day.from} onChange={(e) => change(i, { from: e.target.value })} aria-label={`يفتح ${DAY_NAMES.ar[i]}`} dir="ltr" className="input w-32" />
                    <span className="text-zinc-600">إلى</span>
                    <input type="time" required name={`to-${i}`} value={day.to} onChange={(e) => change(i, { to: e.target.value })} aria-label={`يغلق ${DAY_NAMES.ar[i]}`} dir="ltr" className="input w-32" />
                  </span>
                ) : (
                  <span className="text-zinc-600">مغلق</span>
                )}
                {i === 0 && (
                  <button type="button" onClick={copyFirst} className="btn-link min-h-11">
                    انسخه لكل الأيام
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-zinc-600">إذا أغلقت بعد منتصف الليل فاكتب الوقت كما هو، مثل من 16:00 إلى 02:00.</p>
        </>
      )}
      <button className="btn-primary min-h-11 self-start">احفظ الأوقات</button>
    </ActionForm>
  );
}
