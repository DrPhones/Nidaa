"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import type { Program } from "@/server/loyalty";
import { saveProgramAction } from "./actions";

export function ProgramForm({ program }: { program: Program | null }) {
  const [kind, setKind] = useState<Program["kind"]>(program?.kind ?? "stamps");
  const saved = program?.kind === kind ? program : null;
  const option = (value: Program["kind"], name: string, hint: string) => (
    <label className={`flex flex-1 cursor-pointer items-start gap-3 rounded-xl border p-4 ${kind === value ? "border-brand ring-1 ring-brand" : "border-zinc-300"}`}>
      <input type="radio" name="kind" value={value} checked={kind === value} onChange={() => setKind(value)} className="mt-1 h-5 w-5 accent-brand" />
      <span className="flex flex-col">
        <span className="font-semibold">{name}</span>
        <span className="text-sm text-zinc-600">{hint}</span>
      </span>
    </label>
  );
  return (
    <ActionForm
      action={saveProgramAction}
      className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4"
      confirm={program && program.kind !== kind ? "تغيير النوع يبدأ رصيداً جديداً لكل البطاقات. متأكد؟" : undefined}
      confirmLabel="نعم، غيّر النوع"
    >
      <fieldset className="flex flex-wrap gap-3">
        <legend className="mb-2 font-medium">نوع البرنامج</legend>
        {option("stamps", "أختام", "ختم لكل طلب، مثل: 6 قهوات والسابعة مجاناً.")}
        {option("points", "نقاط", "نقاط على قدر المبلغ. تحتاج أن يكون على الطلب مبلغ.")}
      </fieldset>
      <div key={kind} className="flex flex-wrap items-end gap-3">
        {kind === "points" && (
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium">نقاط لكل ريال</span>
            <input name="pointsPerRiyal" required inputMode="decimal" dir="ltr" maxLength={6} defaultValue={saved ? String(Number(saved.pointsPerRiyal)) : "1"} className="input w-28 text-center" />
          </label>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">{kind === "points" ? "النقاط للمكافأة" : "الأختام للمكافأة"}</span>
          <input name="stampsRequired" required inputMode="numeric" dir="ltr" maxLength={6} defaultValue={saved?.stampsRequired ?? (kind === "points" ? 200 : 6)} className="input w-28 text-center" />
        </label>
        <label className="flex min-w-56 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">المكافأة</span>
          <input name="reward" required maxLength={100} defaultValue={program?.reward ?? ""} className="input" placeholder="قهوة مجاناً" />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-3">
        <input name="active" type="checkbox" role="switch" defaultChecked={program?.active ?? true} className="switch" />
        البرنامج يعمل
      </label>
      <button className="btn-primary min-h-11 self-start">احفظ</button>
    </ActionForm>
  );
}
