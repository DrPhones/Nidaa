"use client";

import { useActionState } from "react";
import { createWebhookAction, type CreateWebhookState } from "./actions";

export function NewWebhookForm() {
  const [state, action, pending] = useActionState(createWebhookAction, {} as CreateWebhookState);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-64 flex-1 flex-col gap-1">
          <span className="text-sm font-medium">رابط الاستقبال (https)</span>
          <input name="url" required maxLength={500} dir="ltr" className="input" placeholder="https://pos.example.com/nidaa" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">النوع</span>
          <select name="mode" className="input" defaultValue="live">
            <option value="live">طلبات حقيقية</option>
            <option value="test">طلبات التجربة</option>
          </select>
        </label>
        <button disabled={pending} className="btn-primary">
          إضافة
        </button>
      </form>
      {state.message && (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      )}
      {state.ok && state.secret && (
        <div className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-sm">
          <span className="font-medium">
            سر التوقيع: يتحقق به نظامك من أن الرسالة منّا. انسخه الآن، لن يظهر مرة أخرى.
          </span>
          <code dir="ltr" className="select-all break-all rounded bg-white p-2 font-mono text-xs" data-testid="webhook-secret">
            {state.secret}
          </code>
        </div>
      )}
    </div>
  );
}
