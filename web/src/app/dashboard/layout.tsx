import Link from "next/link";
import { Suspense } from "react";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { ERASE_AFTER_DAYS } from "@/server/establishments";
import { isPlatformAdmin } from "@/server/platform-admin";
import { logoutAction, switchEstablishmentAction } from "./actions";
import { DemoBar } from "./demo-bar";
import { BottomNav, SideNav } from "./nav";

const ROLE_LABEL = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" } as const;

/** Who is signed in, where, and the way to every page they may open. */
async function Frame() {
  const auth = await requireActive();
  const { active } = auth;
  const others = auth.memberships.filter((m) => m.establishmentId !== active.establishmentId);
  const admin = await isPlatformAdmin(getPool(), auth.userId);
  return (
    <>
      <aside className="flex flex-col gap-6 border-zinc-200 bg-white p-4 max-lg:border-b lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:shrink-0 lg:overflow-y-auto lg:border-e print:hidden">
        <div className="flex items-start justify-between gap-3 lg:flex-col lg:px-3">
          <div className="flex max-w-full min-w-0 flex-col">
            <span className="truncate text-lg font-bold">{active.establishmentName}</span>
            <span className="text-sm text-zinc-600">{active.isDemo ? `${ROLE_LABEL[active.role]} · حساب تجريبي` : ROLE_LABEL[active.role]}</span>
            {/* Left to right, so a long address loses its end and not its beginning. */}
            {!active.isDemo && (
              <span dir="ltr" className="truncate text-end text-sm text-zinc-600">
                {auth.email}
              </span>
            )}
          </div>
          <Link href={`/m/${active.establishmentSlug}`} target="_blank" className="btn-link inline-flex min-h-11 shrink-0 items-center max-lg:-mt-2">
            افتح المنيو
          </Link>
        </div>
        <SideNav role={active.role} />
        <div className="hidden flex-col gap-1 border-t border-zinc-200 pt-4 lg:flex">
          <Account others={others} admin={admin} canCreate={auth.memberships.some((m) => m.role === "owner") && !active.isDemo} />
        </div>
      </aside>
      <BottomNav role={active.role} />
      {active.suspended && (
        <p role="alert" className="bg-red-700 px-6 py-3 font-medium text-white lg:hidden print:hidden">
          حساب المنشأة موقوف: لا يظهر للعملاء ولا يقبل طلبات. تواصل معنا لإعادة تشغيله.
        </p>
      )}
    </>
  );
}

function Account({ others, admin, canCreate }: { others: { establishmentId: string; establishmentName: string }[]; admin: boolean; canCreate: boolean }) {
  const row = "flex min-h-11 w-full items-center rounded-lg px-3 text-start text-sm font-medium text-zinc-700 hover:bg-zinc-100";
  return (
    <>
      {others.map((m) => (
        <form key={m.establishmentId} action={switchEstablishmentAction}>
          <input type="hidden" name="establishmentId" value={m.establishmentId} />
          <button className={row}>انتقل إلى {m.establishmentName}</button>
        </form>
      ))}
      {canCreate && (
        <Link href="/onboarding" className={row}>
          أضف منشأة أخرى
        </Link>
      )}
      {admin && (
        <Link href="/platform" className={row}>
          إدارة المنصة
        </Link>
      )}
      <Link href="/account" className={row}>
        حسابي
      </Link>
      <form action={logoutAction}>
        <button className={row}>خروج</button>
      </form>
    </>
  );
}

/** The same account links at the end of the page on a phone, where the side column is not shown. */
async function MobileAccount() {
  const auth = await requireActive();
  const others = auth.memberships.filter((m) => m.establishmentId !== auth.active.establishmentId);
  const admin = await isPlatformAdmin(getPool(), auth.userId);
  return (
    <div className="mx-auto w-full max-w-4xl border-t border-zinc-200 p-4 lg:hidden print:hidden">
      <Account others={others} admin={admin} canCreate={auth.memberships.some((m) => m.role === "owner") && !auth.active.isDemo} />
    </div>
  );
}

/** What the people of this shop must know before anything else on the page. */
async function Notices() {
  const { active } = await requireActive();
  const erase = active.deletionRequestedAt && new Date(active.deletionRequestedAt.getTime() + ERASE_AFTER_DAYS * 86_400_000);
  return (
    <>
      {active.isDemo && <DemoBar slug={active.establishmentSlug} />}
      {active.suspended && (
        <p role="alert" className="bg-red-700 px-6 py-3 font-medium text-white max-lg:hidden print:hidden">
          حساب المنشأة موقوف: لا يظهر للعملاء ولا يقبل طلبات. تواصل معنا لإعادة تشغيله.
        </p>
      )}
      {erase && (
        <p role="alert" className="flex flex-wrap items-center gap-x-4 bg-amber-100 px-6 py-3 font-medium text-amber-900 print:hidden">
          طُلب حذف هذه المنشأة. تُحذف نهائياً في {new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "long", timeZone: "Asia/Riyadh" }).format(erase)}.
          {active.role === "owner" && (
            <Link href="/dashboard/settings" className="underline underline-offset-4">
              تراجع عن الحذف
            </Link>
          )}
        </p>
      )}
    </>
  );
}

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <div className="flex flex-1 flex-col lg:flex-row print:block">
      <Suspense fallback={<div className="border-zinc-200 bg-white max-lg:h-20 max-lg:border-b lg:h-dvh lg:w-64 lg:border-e print:hidden" />}>
        <Frame />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col max-lg:pb-20 print:pb-0">
        <Suspense>
          <Notices />
        </Suspense>
        {children}
        <Suspense>
          <MobileAccount />
        </Suspense>
      </div>
    </div>
  );
}
