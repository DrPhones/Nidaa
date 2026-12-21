"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import type { ActionState } from "@/components/action-form";
import { dishPhoto, shrinkImage } from "@/lib/shrink-image";
import { importMenuAction, importMenuUrlAction } from "./actions";

/** Same limit as the server (MAX_IMAGES); the server checks it again. */
const MAX_PHOTOS = 12;

/**
 * The copy the model reads: menu pages need the detail (2000px); with many
 * photos, which are usually dish photos, 1400px keeps the upload small.
 */
async function readingCopy(file: File, count: number): Promise<File> {
  const blob = await shrinkImage(file, count <= 4 ? 2000 : 1400, count <= 4 ? 0.85 : 0.8);
  return new File([blob], "menu.jpg", { type: "image/jpeg" });
}

function Outcome({ state, error }: { state: ActionState; error: string | null }) {
  if (!error && !state.message) return null;
  const ok = state.ok && !error;
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className={`text-sm ${ok ? "text-emerald-700" : "text-red-700"}`}>
        {error ?? state.message}
      </p>
      {ok && (
        <Link href="/dashboard/menu/review" className="btn-primary self-start">
          راجع الأسعار وانشر
        </Link>
      )}
    </div>
  );
}

function PhotosForm() {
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
          setLocalError("اختر صور المنيو");
          return;
        }
        if (files.length > MAX_PHOTOS) {
          setLocalError(`اختر حتى ${MAX_PHOTOS} صورة في المرة.`);
          return;
        }
        setPreparing(true);
        const data = new FormData();
        try {
          // Two copies of each photo, in the same order: one to read, one small one to show on the menu.
          for (const file of files) {
            data.append("photo", await readingCopy(file, files.length));
            data.append("thumb", await dishPhoto(file));
          }
        } catch {
          setLocalError("تعذّر قراءة إحدى الصور. جرّب صوراً بصيغة JPEG أو PNG.");
          return;
        } finally {
          setPreparing(false);
        }
        // The action must be dispatched inside a transition, not after an await in one.
        startTransition(() => formAction(data));
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">صور المنيو أو صور الوجبات</span>
        <input
          type="file"
          name="photo"
          accept="image/jpeg,image/png,image/webp,image/heic"
          multiple
          disabled={busy}
          className="text-sm file:me-3 file:min-h-11 file:cursor-pointer file:rounded-lg file:border file:border-zinc-300 file:bg-white file:px-4 file:font-medium"
        />
      </label>
      <ul className="list-disc ps-5 text-sm text-zinc-600">
        <li>صفحات منيو مطبوع: صوّرها بالترتيب وبإضاءة جيدة.</li>
        <li>صور وجبات مكتوب عليها الاسم والسعر: كل صورة تصير صنفاً، وصورتها تظهر معه في المنيو.</li>
        <li>حتى {MAX_PHOTOS} صورة في المرة. الأصناف تُضاف كمسودات حتى تعتمد أسعارها.</li>
      </ul>
      <button disabled={busy} className="btn-primary self-start">
        {busy ? "جارٍ قراءة المنيو… قد يستغرق دقيقة" : "استيراد من الصور"}
      </button>
      <Outcome state={state} error={localError} />
    </form>
  );
}

function LinkForm() {
  const [state, formAction, pending] = useActionState(importMenuUrlAction, {} as ActionState);
  // Kept in state so a refused link stays in the field for the owner to correct.
  const [url, setUrl] = useState("");
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium">رابط المنيو</span>
        <input
          name="url"
          // Plain text: the server adds "https://" to "example.com/menu", which a url field would refuse.
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          dir="ltr"
          required
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          maxLength={500}
          disabled={pending}
          placeholder="https://example.com/menu"
          className="input"
        />
      </label>
      <ul className="list-disc ps-5 text-sm text-zinc-600">
        <li>رابط صفحة المنيو في موقعك، أو ملف PDF منشور.</li>
        <li>الرابط يجب أن يفتح بلا تسجيل دخول. صفحات التطبيقات التي لا تظهر إلا داخل التطبيق قد لا تُقرأ.</li>
        <li>الأصناف تُضاف كمسودات حتى تعتمد أسعارها.</li>
      </ul>
      <button disabled={pending} className="btn-primary self-start">
        {pending ? "جارٍ قراءة الرابط… قد يستغرق دقيقة" : "استيراد من الرابط"}
      </button>
      <Outcome state={state} error={null} />
    </form>
  );
}

/** Builds the menu from the owner's material, two ways: photos, or a link. */
export function ImportForm() {
  const [mode, setMode] = useState<"photos" | "link">("photos");
  const tab = (value: "photos" | "link", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === value}
      onClick={() => setMode(value)}
      className={`min-h-11 flex-1 rounded-lg px-4 text-sm font-medium transition-colors ${
        mode === value ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-600 hover:text-zinc-900"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="طريقة الاستيراد" className="flex gap-1 rounded-xl bg-zinc-100 p-1">
        {tab("photos", "من صور")}
        {tab("link", "من رابط")}
      </div>
      <div role="tabpanel">{mode === "photos" ? <PhotosForm /> : <LinkForm />}</div>
    </div>
  );
}
