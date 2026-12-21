"use client";

import { startTransition, useActionState, useState } from "react";
import type { ActionState } from "@/components/action-form";
import { uploadLogoAction } from "./actions";

const MAX_SIDE = 512;
const MAX_BYTES = 300_000; // same as the server (MAX_LOGO_BYTES); the server checks it again

async function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Redraws the logo in the browser (longest side 512px): a small PNG keeps
 * transparency; if that is still too big, WebP. The server checks the real
 * type and size again.
 */
async function shrink(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const png = await toBlob(canvas, "image/png");
  if (png && png.size <= MAX_BYTES) return new File([png], "logo.png", { type: "image/png" });
  const webp = await toBlob(canvas, "image/webp", 0.9);
  if (webp && webp.type === "image/webp" && webp.size <= MAX_BYTES) return new File([webp], "logo.webp", { type: "image/webp" });
  throw new Error("too big");
}

export function LogoForm() {
  const [state, formAction, pending] = useActionState(uploadLogoAction, {} as ActionState);
  const [preparing, setPreparing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const busy = pending || preparing;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        setLocalError(null);
        const input = event.currentTarget.elements.namedItem("logo") as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) {
          setLocalError("اختر صورة الشعار");
          return;
        }
        setPreparing(true);
        let logo: File;
        try {
          logo = await shrink(file);
        } catch {
          setLocalError("تعذّر تجهيز الصورة. جرّب صورة PNG أو JPEG أبسط.");
          return;
        } finally {
          setPreparing(false);
        }
        const data = new FormData();
        data.set("logo", logo);
        startTransition(() => formAction(data));
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">صورة الشعار</span>
        <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" disabled={busy} className="text-sm file:me-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-zinc-300 file:bg-white file:px-4 file:font-medium" />
      </label>
      <button disabled={busy} className="btn-secondary self-start">
        {busy ? "جارٍ الرفع…" : "رفع الشعار"}
      </button>
      {(localError || state.message) && (
        <p role="alert" className={`text-sm ${state.ok && !localError ? "text-emerald-700" : "text-red-700"}`}>
          {localError ?? state.message}
        </p>
      )}
    </form>
  );
}
