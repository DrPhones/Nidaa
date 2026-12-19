"use client";

import { startTransition, useActionState, useState } from "react";
import type { ActionState } from "@/components/action-form";
import { importMenuAction } from "./actions";

const MAX_SIDE = 2000;

/**
 * Shrinks the photo in the browser (longest side 2000px, JPEG) before upload:
 * faster on mobile data, cheaper to read, and enough for menu text. The server
 * still checks the real file type and size.
 */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("could not encode image");
  return new File([blob], "menu.jpg", { type: "image/jpeg" });
}

export function ImportForm() {
  const [state, formAction, pending] = useActionState(importMenuAction, {} as ActionState);
  const [preparing, setPreparing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const busy = pending || preparing;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setLocalError(null);
        const input = event.currentTarget.elements.namedItem("photo") as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) {
          setLocalError("اختر صورة المنيو");
          return;
        }
        setPreparing(true);
        let photo: File;
        try {
          photo = await shrink(file);
        } catch {
          setLocalError("تعذّر قراءة الصورة. جرّب صورة JPEG أو PNG.");
          return;
        } finally {
          setPreparing(false);
        }
        const data = new FormData();
        data.set("photo", photo);
        // The action must be dispatched inside a transition, not after an await in one.
        startTransition(() => formAction(data));
      }}
    >
      <input
        type="file"
        name="photo"
        accept="image/jpeg,image/png,image/webp,image/heic"
        capture="environment"
        disabled={busy}
        className="text-sm"
      />
      <p className="text-xs text-zinc-500">
        صوّر المنيو بوضوح وبإضاءة جيدة. الأصناف تُضاف كمسودات، وكل سعر يحتاج مراجعتك قبل النشر.
      </p>
      <button disabled={busy} className="btn-primary self-start">
        {busy ? "جارٍ قراءة المنيو… قد يستغرق دقيقة" : "استيراد"}
      </button>
      {(localError || state.message) && (
        <p role="alert" className={`text-sm ${state.ok && !localError ? "text-emerald-700" : "text-red-700"}`}>
          {localError ?? state.message}
        </p>
      )}
    </form>
  );
}
