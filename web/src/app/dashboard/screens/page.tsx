import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranches } from "@/server/establishments";
import { listScreens } from "@/server/tickets";
import { revokeScreenAction } from "./actions";
import { NewScreenForm } from "./new-screen-form";

export const metadata: Metadata = { title: "الشاشات | نداء" };

async function Screens() {
  const auth = await requireOwner();
  const [branches, screens] = await Promise.all([
    listBranches(getPool(), auth.active.establishmentId),
    listScreens(getPool(), auth.active.establishmentId),
  ]);
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-bold">الشاشات</h1>
      <p className="text-sm text-zinc-600">
        شاشة المطبخ تعرض الطلبات قيد التحضير ويضغط عليها الطاقم عند الجاهزية. شاشة الصالة تعرض الأرقام الجاهزة
        للعملاء. أي رابط مسرّب يُلغى من هنا فوراً.
      </p>
      <NewScreenForm branches={branches} />
      <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
        {screens.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 p-3">
            <div className="flex flex-col">
              <span className="font-medium">{s.name}</span>
              <span className="text-sm text-zinc-600">
                {s.kind === "kitchen" ? "مطبخ" : s.kind === "waiting" ? "صالة" : "عند الكاشير"} · {branchName.get(s.branchId)}
              </span>
            </div>
            <ActionForm action={revokeScreenAction} className="flex flex-col gap-1">
              <input type="hidden" name="screenId" value={s.id} />
              <button className="btn-danger">إلغاء الرابط</button>
            </ActionForm>
          </li>
        ))}
        {screens.length === 0 && <li className="p-3 text-sm text-zinc-500">لا شاشات بعد.</li>}
      </ul>
    </div>
  );
}

export default function ScreensPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Screens />
      </Suspense>
    </main>
  );
}
