import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AUDIT_PAGE_SIZE, listAuditEvents, type AuditEvent } from "@/server/audit";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";

export const metadata: Metadata = { title: "سجل العمليات" };

const ROLE: Record<string, string> = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" };

function describe(e: AuditEvent): string {
  const d = e.details;
  switch (e.action) {
    case "staff.added":
      return `أُضيف ${d.email ?? "مستخدم"} (${ROLE[String(d.role)] ?? d.role})`;
    case "staff.removed":
      return `أُزيل ${d.email ?? "مستخدم"} (${ROLE[String(d.role)] ?? d.role})`;
    case "item.price_changed":
      return `سعر «${d.name}» من ${d.from} إلى ${d.to} ر.س`;
    case "reward.redeemed":
      return `صُرفت مكافأة: ${d.reward}`;
  }
}

async function Audit() {
  const auth = await requireOwner();
  const events = await listAuditEvents(getPool(), auth.active.establishmentId);
  const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold">سجل العمليات</h1>
        <p className="text-sm text-zinc-600">
          إضافة وإزالة الموظفين، وتغيير الأسعار، وصرف المكافآت. آخر {AUDIT_PAGE_SIZE} عملية، بتوقيت الرياض. لا يمكن تعديله أو
          حذفه من التطبيق.
        </p>
      </header>
      {events.length === 0 ? (
        <p className="text-sm text-zinc-500">لا عمليات بعد.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
          {events.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 p-3">
              <span>{describe(e)}</span>
              <span className="text-xs text-zinc-500">
                {time.format(e.createdAt)} · <span dir="ltr">{e.actorEmail ?? "—"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AuditPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Audit />
      </Suspense>
    </main>
  );
}
