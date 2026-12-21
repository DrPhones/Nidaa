import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "الصفحة غير موجودة", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-bold">الصفحة غير موجودة</h1>
      <p className="text-zinc-700">الرابط غير صحيح أو انتهت صلاحيته. إن وصلك من محل، اطلب منه الرابط من جديد.</p>
      <Link href="/" className="btn-link inline-flex min-h-11 items-center">
        الصفحة الرئيسية
      </Link>
    </main>
  );
}
