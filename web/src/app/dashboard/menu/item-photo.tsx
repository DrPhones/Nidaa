"use client";

import { startTransition, useActionState, useState } from "react";
import { ActionForm, type ActionState } from "@/components/action-form";
import { dishPhoto } from "@/lib/shrink-image";
import { removeItemPhotoAction, setItemPhotoAction } from "./actions";

/** The photo of one menu item: shows it, replaces it, or removes it. */
export function ItemPhoto({ itemId, name, version }: { itemId: string; name: string; version: number | null }) {
  const [state, formAction, pending] = useActionState(setItemPhotoAction, {} as ActionState);
  const [preparing, setPreparing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const busy = pending || preparing;
  const inputId = `photo-${itemId}`;

  return (
    <div className="flex flex-wrap items-start gap-3">
      {version !== null && (
        // eslint-disable-next-line @next/next/no-img-element -- the shop's own small photo, served by our route
        <img
          src={`/dashboard/menu/photo/${itemId}?v=${version}`}
          alt={`صورة ${name}`}
          width={80}
          height={80}
          className="h-20 w-20 rounded-lg object-cover"
        />
      )}
      <div className="flex flex-col gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          {version !== null ? "تغيير صورة الصنف" : "صورة الصنف (اختياري)"}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic"
          disabled={busy}
          className="text-sm file:me-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-zinc-300 file:bg-white file:px-4 file:font-medium"
          onChange={async (event) => {
            const input = event.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            setLocalError(null);
            setPreparing(true);
            const data = new FormData();
            data.set("itemId", itemId);
            try {
              data.set("photo", await dishPhoto(file));
            } catch {
              setLocalError("تعذّر تجهيز الصورة. جرّب صورة JPEG أو PNG.");
              return;
            } finally {
              setPreparing(false);
              input.value = "";
            }
            startTransition(() => formAction(data));
          }}
        />
        {busy && <p className="text-sm text-zinc-600">جارٍ رفع الصورة…</p>}
        {(localError || state.message) && (
          <p role="alert" className={`text-sm ${state.ok && !localError ? "text-emerald-700" : "text-red-700"}`}>
            {localError ?? state.message}
          </p>
        )}
        {version !== null && (
          <ActionForm action={removeItemPhotoAction} className="flex flex-col gap-1" confirm={`حذف صورة «${name}»؟`}>
            <input type="hidden" name="itemId" value={itemId} />
            <button className="btn-danger min-h-11 self-start">حذف الصورة</button>
          </ActionForm>
        )}
      </div>
    </div>
  );
}
