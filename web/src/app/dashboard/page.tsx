import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { DashPage } from "@/components/dash-page";
import { arabicCount, formatDuration, CALLS, ORDERS } from "@/lib/arabic-count";
import { halalas } from "@/lib/cart";
import { formatPrice } from "@/lib/price";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranches } from "@/server/establishments";
import { getReport } from "@/server/reports";
import { listOpenCalls } from "@/server/tables";
import { listTodayTickets } from "@/server/tickets";
import { StartHere } from "./start-here";

export const metadata: Metadata = { title: "لوحة التحكم" };

async function Today() {
  const auth = await requireActive();
  const { establishmentId, role, branchId, isDemo } = auth.active;
  const pool = getPool();
  const branches = (await listBranches(pool, establishmentId)).filter((b) => role === "owner" || b.id === branchId);
  if (branches.length === 0) return <p>لا يوجد فرع متاح لحسابك. راجع المالك.</p>;
  const [now, report] = await Promise.all([
    Promise.all(
      branches.map(async (b) => {
        const [tickets, calls] = await Promise.all([listTodayTickets(pool, establishmentId, b.id), listOpenCalls(pool, establishmentId, b.id)]);
        const count = (...statuses: string[]) => tickets.filter((t) => statuses.includes(t.status)).length;
        return { ...b, placed: count("placed"), waiting: count("waiting"), ready: count("ready", "seen"), calls: calls.length };
      }),
    ),
    role === "cashier" ? null : getReport(pool, establishmentId, { branchId: role === "owner" ? undefined : branches[0].id, range: { days: 1 } }),
  ]);
  return (
    <>
      <AutoRefresh seconds={15} />
      <h1 className="text-2xl font-bold">اليوم</h1>
      {role === "owner" && !isDemo && <StartHere establishmentId={establishmentId} />}
      <ul className="flex flex-col gap-3">
        {now.map((b) => {
          const attention = b.placed + b.calls;
          return (
            <li key={b.id}>
              <Link href={`/dashboard/tickets?branch=${b.id}`} className={`flex flex-wrap items-center justify-between gap-x-8 gap-y-3 rounded-2xl border bg-white p-4 hover:border-brand sm:p-5 ${attention > 0 ? "border-brand ring-2 ring-brand/30" : "border-zinc-200"}`}>
                <span className="flex flex-col">
                  <span className="text-lg font-bold">{b.name}</span>
                  <span className={attention > 0 ? "font-medium text-brand" : "text-zinc-600"}>
                    {[b.placed > 0 && `${b.placed} بانتظار قبولك`, b.calls > 0 && `${arabicCount(b.calls, CALLS)} من الطاولات`].filter(Boolean).join("، ") || "لا شيء ينتظرك"}
                  </span>
                </span>
                <span className="flex gap-6 text-zinc-700">
                  <span>
                    قيد التحضير <b className="text-xl text-zinc-900 tabular-nums">{b.waiting}</b>
                  </span>
                  <span>
                    جاهز <b className="text-xl text-zinc-900 tabular-nums">{b.ready}</b>
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {report && report.orders > 0 && (
        <section aria-label="أرقام اليوم" className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
          <p className="text-lg">
            {arabicCount(report.orders, ORDERS)} اليوم
            {halalas(report.sales.total) > 0 && (
              <>
                ، ومبيعات <bdi className="font-bold">{formatPrice(report.sales.total)}</bdi>
              </>
            )}
            {report.prepAvgSeconds !== null && `، ومتوسط التحضير ${formatDuration(report.prepAvgSeconds)}`}.
          </p>
          <Link href="/dashboard/reports?days=1" className="btn-link inline-flex min-h-11 items-center self-start">
            تفاصيل اليوم
          </Link>
        </section>
      )}
    </>
  );
}

export default function DashboardPage() {
  return (
    <DashPage>
      <Today />
    </DashPage>
  );
}
