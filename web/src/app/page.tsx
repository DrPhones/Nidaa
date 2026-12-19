import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-3xl font-bold">منيو ونداء وولاء لمطعمك</h1>
      <p className="text-lg text-zinc-700">
        منيو إلكتروني لمطعمك، ونداء على جوال العميل لما يجهز طلبه، بدون تطبيق وبدون أجهزة.
      </p>
      <div className="flex gap-3">
        <Link href="/login" className="btn-primary">
          ابدأ الآن
        </Link>
      </div>
    </main>
  );
}
