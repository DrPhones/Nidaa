import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listBranches } from "@/server/establishments";
import { listTodayTickets, type Ticket, type TicketStatus } from "@/server/tickets";
import { ticketTransitionAction } from "./actions";
import { NewTicketForm } from "./new-ticket-form";

export const metadata: Metadata = { title: "الطلبات" };

const STATUS: Record<TicketStatus, { label: string; className: string }> = {
  waiting: { label: "قيد التحضير", className: "bg-amber-100 text-amber-800" },
  ready: { label: "جاهز، بانتظار العميل", className: "bg-emerald-100 text-emerald-800" },
  seen: { label: "العميل شاف التنبيه", className: "bg-emerald-100 text-emerald-800" },
  handed_over: { label: "تم التسليم", className: "bg-zinc-100 text-zinc-600" },
  cancelled: { label: "ملغي", className: "bg-zinc-100 text-zinc-500 line-through" },
};

function Transition({
  ticket,
  to,
  label,
  primary,
  confirm,
  confirmLabel,
}: {
  ticket: Ticket;
  to: string;
  label: string;
  primary?: boolean;
  confirm?: string;
  confirmLabel?: string;
}) {
  return (
    <ActionForm action={ticketTransitionAction} className="flex flex-col gap-1" confirm={confirm} confirmLabel={confirmLabel}>
      <input type="hidden" name="ticketId" value={ticket.id} />
      <input type="hidden" name="branchId" value={ticket.branchId} />
      <input type="hidden" name="to" value={to} />
      <button className={`${primary ? "btn-primary" : "btn-secondary"} min-h-11 px-3 py-2 text-sm`}>{label}</button>
    </ActionForm>
  );
}

async function Tickets({ searchParams }: { searchParams: Promise<{ branch?: string | string[] }> }) {
  const auth = await requireActive();
  const { branch } = await searchParams;
  const all = await listBranches(getPool(), auth.active.establishmentId);
  const allowed = auth.active.role === "owner" ? all : all.filter((b) => b.id === auth.active.branchId);
  const current = allowed.find((b) => b.id === branch) ?? allowed[0];
  if (!current) return <p>لا يوجد فرع متاح لحسابك.</p>;
  const tickets = await listTodayTickets(getPool(), auth.active.establishmentId, current.id);

  return (
    <div className="flex flex-col gap-5">
      <AutoRefresh seconds={5} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">طلبات اليوم</h1>
        {allowed.length > 1 && (
          <nav className="flex flex-wrap gap-2">
            {allowed.map((b) => (
              <Link
                key={b.id}
                href={`/dashboard/tickets?branch=${b.id}`}
                className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm ${b.id === current.id ? "border-brand bg-brand text-white" : "border-zinc-300"}`}
              >
                {b.name}
              </Link>
            ))}
          </nav>
        )}
      </header>

      <NewTicketForm branchId={current.id} />

      <ul className="flex flex-col gap-2">
        {tickets.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3">
            <div className="flex items-center gap-3">
              <span className="min-w-14 text-center text-2xl font-black" dir="ltr">
                {t.number}
              </span>
              <div className="flex flex-col">
                <span className={`self-start rounded-full px-2 py-0.5 text-xs ${STATUS[t.status].className}`}>
                  {STATUS[t.status].label}
                </span>
                {t.isTest && <span className="self-start rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-800">تجربة</span>}
                {t.comingAt && t.status === "seen" && (
                  <span className="self-start rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">العميل جاي</span>
                )}
                {(t.customerName || t.note) && (
                  <span className="text-sm text-zinc-600">{[t.customerName, t.note].filter(Boolean).join(" · ")}</span>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {t.status === "waiting" && <Transition ticket={t} to="ready" label="جاهز" primary />}
              {(t.status === "ready" || t.status === "seen") && <Transition ticket={t} to="handed_over" label="تم التسليم" primary />}
              {t.status === "waiting" && (
                <Transition
                  ticket={t}
                  to="handed_over"
                  label="تم التسليم"
                  confirm={`تسليم طلب ${t.number} الآن؟ لن يصل للعميل تنبيه «جاهز».`}
                  confirmLabel="نعم، تم التسليم"
                />
              )}
              {(t.status === "waiting" || t.status === "ready" || t.status === "seen") && (
                <Transition
                  ticket={t}
                  to="cancelled"
                  label="إلغاء"
                  confirm={`إلغاء طلب ${t.number}؟`}
                  confirmLabel="نعم، ألغِ الطلب"
                />
              )}
              {t.status !== "handed_over" && t.status !== "cancelled" && (
                <a href={`/t/${t.publicToken}`} target="_blank" className="btn-link inline-flex min-h-11 items-center">
                  صفحة العميل
                </a>
              )}
            </div>
          </li>
        ))}
        {tickets.length === 0 && <li className="text-sm text-zinc-500">لا طلبات اليوم بعد.</li>}
      </ul>
    </div>
  );
}

export default function TicketsPage({ searchParams }: PageProps<"/dashboard/tickets">) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Tickets searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
