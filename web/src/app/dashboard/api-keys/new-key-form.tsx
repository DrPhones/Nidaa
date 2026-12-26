"use client";

import { useActionState } from "react";
import { createApiKeyAction, type CreateApiKeyState } from "./actions";

export function NewKeyForm({ branches }: { branches: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(createApiKeyAction, {} as CreateApiKeyState);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الاسم</span>
          <input name="name" required maxLength={60} className="input" placeholder="كاشير الفرع الرئيسي" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الفرع</span>
          <select name="branchId" className="input" defaultValue={branches[0]?.id}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
            <option value="all">كل الفروع</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">النوع</span>
          <select name="mode" className="input" defaultValue="live">
            <option value="live">حقيقي</option>
            <option value="test">تجربة (لا يرن أي جوال)</option>
          </select>
        </label>
        <button disabled={pending} className="btn-primary">
          إنشاء مفتاح
        </button>
      </form>
      {state.message && (
        <p role="alert" className="text-sm text-red-700">
          {state.message}
        </p>
      )}
      {state.ok && state.key && (
        <div className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-sm">
          <span className="font-medium">
            انسخ المفتاح الآن وضعه في نظام الكاشير. لن يظهر مرة أخرى، ولا تشاركه في محادثة أو بريد.
          </span>
          <code dir="ltr" className="select-all break-all rounded bg-white p-2 font-mono text-xs" data-testid="new-api-key">
            {state.key}
          </code>
        </div>
      )}
    </div>
  );
}
