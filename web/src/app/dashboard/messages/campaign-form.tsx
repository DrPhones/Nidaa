"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { sendCampaignAction } from "./actions";

/** The message with its look on a phone beside it, so a typo is seen before hundreds of people see it. */
export function CampaignForm({ shop, subscribers, disabled }: { shop: string; subscribers: number; disabled: boolean }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  return (
    <div className="grid gap-5 rounded-2xl border border-zinc-200 bg-white p-4 md:grid-cols-[3fr_2fr]">
      <ActionForm
        action={sendCampaignAction}
        className="flex flex-col gap-3"
        confirm={`إرسال الرسالة إلى ${subscribers} من عملائك الآن؟ لا يمكن التراجع بعد الإرسال.`}
        confirmLabel="نعم، أرسلها"
        onSuccess={() => {
          setTitle("");
          setBody("");
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">العنوان</span>
          <input name="title" required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="القهوة علينا اليوم" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium">الرسالة</span>
          <textarea name="body" required maxLength={180} rows={3} value={body} onChange={(e) => setBody(e.target.value)} className="input" />
          <span className="text-sm text-zinc-600">{180 - body.length} حرفاً متبقياً</span>
        </label>
        <button disabled={disabled} className="btn-primary min-h-11 self-start">
          أرسل
        </button>
      </ActionForm>
      <div aria-hidden="true" className="flex items-start justify-center rounded-xl bg-zinc-200 p-4">
        <div className="flex w-full max-w-72 flex-col gap-0.5 rounded-2xl bg-white p-3 text-sm shadow">
          <span className="text-xs text-zinc-600">{shop}</span>
          <span className="font-semibold break-words">{title || "العنوان"}</span>
          <span className="break-words">{body || "نص الرسالة"}</span>
        </div>
      </div>
    </div>
  );
}
