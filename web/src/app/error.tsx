"use client";

import Link from "next/link";
import { useEffect } from "react";

// Shown when a page fails after the root layout rendered. The message stays general:
// details of server errors are never sent to the browser, only a digest for the logs.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-bold">تعذّر عرض الصفحة</h1>
      <p className="text-zinc-700">حدث خطأ غير متوقع. جرّب مرة أخرى، وإن تكرر فارجع للصفحة الرئيسية.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => retry()} className="btn-primary">
          حاول مرة أخرى
        </button>
        <Link href="/" className="btn-link inline-flex min-h-11 items-center">
          الصفحة الرئيسية
        </Link>
      </div>
    </main>
  );
}
