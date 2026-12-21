"use client";

import { startTransition, useActionState, useState } from "react";
import type { ActionState } from "@/components/action-form";
import { importMenuAction } from "./actions";

const MAX_SIDE = 2000;
/** Same limit as the server (MAX_IMAGES); the server checks it again. */
const MAX_PHOTOS = 4;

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
        const files = [...(input.files ?? [])];
        if (files.length === 0) {
          setLocalError("اختر صورة المنيو");
          return;
        }
        if (files.length > MAX_PHOTOS) {
          setLocalError(`اختر حتى ${MAX_PHOTOS} صور.`);
          return;
        }
        setPreparing(true);
        let photos: File[];
        try {
          photos = await Promise.all(files.map(shrink));
        } catch {
          setLocalError("تعذّر قراءة إحدى الصور. جرّب صوراً بصيغة JPEG أو PNG.");
          return;
        } finally {
          setPreparing(false);
        }
        const data = new FormData();
        for (const photo of photos) data.append("photo", photo);
        // The action must be dispatched inside a transition, not after an await in one.
        startTransition(() => formAction(data));
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">صور المنيو</span>
        <input
          type="file"
          name="photo"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          disabled={busy}
          className="text-sm file:me-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-zinc-300 file:bg-white file:px-4 file:font-medium"
        />
      </label>
      <p className="text-xs text-zinc-500">
        حتى {MAX_PHOTOS} صور لصفحات المنيو بالترتيب، بوضوح وإضاءة جيدة. الأصناف تُضاف كمسودات، وكل سعر يحتاج مراجعتك قبل
        النشر.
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
