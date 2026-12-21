import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranches } from "@/server/establishments";
import { logoutAction, switchEstablishmentAction } from "./actions";
import { StartHere } from "./start-here";

export const metadata: Metadata = { title: "لوحة التحكم" };

const ROLE_LABEL = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" } as const;

async function Dashboard() {
  const auth = await requireActive();
  const branches = await listBranches(getPool(), auth.active.establishmentId);
  const others = auth.memberships.filter((m) => m.establishmentId !== auth.active.establishmentId);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{auth.active.establishmentName}</h1>
          <p className="text-sm text-zinc-600">
            {ROLE_LABEL[auth.active.role]} · <span dir="ltr">{auth.email}</span>
          </p>
        </div>
        <form action={logoutAction}>
          <button className="btn-link inline-flex min-h-11 min-w-11 items-center justify-center">خروج</button>
        </form>
      </header>

      {auth.active.role === "owner" && <StartHere establishmentId={auth.active.establishmentId} />}

      <nav className="grid gap-3 sm:grid-cols-2">
        <Link href="/dashboard/tickets" className="card">
          <span className="font-semibold">الطلبات</span>
          <span className="text-sm text-zinc-600">طلب جديد، جاهز، تم التسليم</span>
        </Link>
        <Link href="/dashboard/loyalty" className="card">
          <span className="font-semibold">بطاقة الأختام</span>
          <span className="text-sm text-zinc-600">صرف المكافآت وإعداد البرنامج</span>
        </Link>
        {auth.active.role === "owner" && (
          <Link href="/dashboard/team" className="card">
            <span className="font-semibold">الفريق والفروع</span>
            <span className="text-sm text-zinc-600">إضافة الكاشير ومدير الفرع، وإضافة الفروع</span>
          </Link>
        )}
        {auth.active.role === "owner" && (
          <Link href="/dashboard/screens" className="card">
            <span className="font-semibold">الشاشات</span>
            <span className="text-sm text-zinc-600">شاشة المطبخ وشاشة الصالة وشاشة الكاشير</span>
          </Link>
        )}
        {auth.active.role === "owner" && (
          <Link href="/dashboard/reports" className="card">
            <span className="font-semibold">التقارير والتقييمات</span>
            <span className="text-sm text-zinc-600">أوقات التحضير، ساعات الذروة، ملاحظات العملاء</span>
          </Link>
        )}
        {auth.active.role === "owner" && (
          <Link href="/dashboard/api-keys" className="card">
            <span className="font-semibold">الربط مع الكاشير</span>
            <span className="text-sm text-zinc-600">مفاتيح الـ API لنظام نقاط البيع</span>
          </Link>
        )}
        {auth.active.role === "owner" && (
          <a href="/dashboard/export" className="card" download>
            <span className="font-semibold">تصدير بيانات المنشأة</span>
            <span className="text-sm text-zinc-600">ملف JSON بالمنيو والطلبات والتقييمات والبطاقات والفريق</span>
          </a>
        )}
        {auth.active.role === "owner" && (
          <Link href="/dashboard/audit" className="card">
            <span className="font-semibold">سجل العمليات</span>
            <span className="text-sm text-zinc-600">من أضاف موظفاً أو غيّر سعراً أو صرف مكافأة</span>
          </Link>
        )}
        {auth.active.role === "owner" && (
          <Link href="/dashboard/brand" className="card">
            <span className="font-semibold">الهوية وشكل المنيو</span>
            <span className="text-sm text-zinc-600">الشعار والعبارة واللون، وشكل صفحة المنيو</span>
          </Link>
        )}
        {auth.active.role === "owner" && (
          <Link href="/dashboard/menu" className="card">
            <span className="font-semibold">المنيو</span>
            <span className="text-sm text-zinc-600">الأقسام والأصناف والأسعار</span>
          </Link>
        )}
        <Link href={`/m/${auth.active.establishmentSlug}`} className="card">
          <span className="font-semibold">صفحة المنيو للعملاء</span>
          <span className="text-sm text-zinc-600" dir="ltr">
            /m/{auth.active.establishmentSlug}
          </span>
        </Link>
      </nav>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">الفروع</h2>
        <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
          {branches.map((b) => (
            <li key={b.id} className="p-3">
              {b.name}
            </li>
          ))}
        </ul>
      </section>

      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">منشآتك الأخرى</h2>
          {others.map((m) => (
            <form key={m.establishmentId} action={switchEstablishmentAction}>
              <input type="hidden" name="establishmentId" value={m.establishmentId} />
              <button className="btn-secondary w-full">{m.establishmentName}</button>
            </form>
          ))}
        </section>
      )}

      {auth.memberships.some((m) => m.role === "owner") && (
        <Link href="/onboarding" className="btn-link inline-flex min-h-11 items-center self-start">
          + منشأة جديدة
        </Link>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-6">
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Dashboard />
      </Suspense>
    </main>
  );
}
