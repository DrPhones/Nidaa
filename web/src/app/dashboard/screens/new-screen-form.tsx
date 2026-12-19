"use client";

import { useActionState } from "react";
import { createScreenAction, type CreateScreenState } from "./actions";

export function NewScreenForm({ branches }: { branches: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createScreenAction, {} as CreateScreenState);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الفرع</span>
          <select name="branchId" className="input">
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">النوع</span>
          <select name="kind" className="input">
            <option value="kitchen">شاشة المطبخ (تعلّم الطلب جاهز)</option>
            <option value="waiting">شاشة الصالة (أرقام فقط)</option>
            <option value="counter">شاشة العميل عند الكاشير (رمز QR للطلب الجديد)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الاسم</span>
          <input name="name" required maxLength={60} className="input" placeholder="شاشة المطبخ" />
        </label>
        <button disabled={pending} className="btn-primary">
          إنشاء
        </button>
      </form>
      {state.message && (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      )}
      {state.ok && state.link && (
        <div className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-sm">
          <span className="font-medium">افتح هذا الرابط على جهاز الشاشة. يظهر مرة واحدة فقط، احفظه الآن:</span>
          <a href={state.link} target="_blank" dir="ltr" className="btn-link break-all">
            {state.link}
          </a>
        </div>
      )}
    </div>
  );
}
