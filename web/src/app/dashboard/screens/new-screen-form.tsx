"use client";

import { useActionState, useEffect, useState } from "react";
import { createScreenAction, type CreateScreenState } from "./actions";
import { ScreenLinkBox, SCREEN_LINK_CHANGED } from "./screen-link-box";

export function NewScreenForm({ branches, station }: { branches: { id: string; name: string }[]; station: string }) {
  const [state, action, pending] = useActionState(createScreenAction, {} as CreateScreenState);
  // Once this screen gets a new link or is revoked in the list, the link shown here is dead: hide it.
  const [deadFor, setDeadFor] = useState<CreateScreenState | null>(null);
  useEffect(() => {
    const onChanged = (event: Event) => {
      if ((event as CustomEvent<string>).detail === state.screenId) setDeadFor(state);
    };
    window.addEventListener(SCREEN_LINK_CHANGED, onChanged);
    return () => window.removeEventListener(SCREEN_LINK_CHANGED, onChanged);
  }, [state]);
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
            <option value="kitchen">{station}: يرى الطلبات ويعلّمها جاهزة</option>
            <option value="waiting">الصالة: أرقام الطلبات الجاهزة</option>
            <option value="counter">أمام العميل عند الكاشير: باركود الطلب الجديد</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الاسم</span>
          <input name="name" required maxLength={60} className="input" placeholder={`شاشة ${station}`} />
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
      {state.ok && state.link && deadFor !== state && <ScreenLinkBox link={state.link} qrDataUrl={state.qrDataUrl} name={state.name} />}
    </div>
  );
}
