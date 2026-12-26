import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { BranchTabs } from "@/components/branch-tabs";
import { DashPage } from "@/components/dash-page";
import { BellIcon, ReceiptIcon } from "@/components/icons";
import { openLine } from "@/lib/customer-text";
import { formatPrice } from "@/lib/price";
import { chooseBranch } from "@/server/branch-choice";
import { getBranchSettings, type BranchSettings } from "@/server/branch-settings";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listOpenCalls, type ServiceCall } from "@/server/tables";
import { listTodayTickets, type BoardTicket } from "@/server/tickets";
import { finishCallAction, pauseOrdersAction } from "./actions";
import { Elapsed } from "./elapsed";
import { NewTicketForm } from "./new-ticket-form";
import { OrderAlert } from "./order-alert";
import { OrderCard } from "./order-card";

export const metadata: Metadata = { title: "الطلبات" };

function Group({ title, tickets, empty }: { title: string; tickets: BoardTicket[]; empty?: string }) {
  if (tickets.length === 0 && !empty) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">
        {title} {tickets.length > 0 && <span className="font-normal text-zinc-600">({tickets.length})</span>}
      </h2>
      {tickets.length === 0 ? (
        <p className="text-zinc-600">{empty}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {tickets.map((t) => (
            <OrderCard key={t.id} ticket={t} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Calls({ calls, branchId }: { calls: ServiceCall[]; branchId: string }) {
  if (calls.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">الطاولات تناديك</h2>
      <ul className="flex flex-wrap gap-3">
        {calls.map((call) => (
          <li key={call.id} className="flex items-center gap-4 rounded-2xl border border-amber-300 bg-amber-50 py-2 ps-4 pe-2">
            <span className="flex items-center gap-2 font-bold text-amber-950">
              {call.kind === "bill" ? <ReceiptIcon /> : <BellIcon />}
              طاولة {call.table}: {call.kind === "bill" ? "الحساب" : "موظف"}
            </span>
            <Elapsed since={call.createdAt.getTime()} />
            <ActionForm action={finishCallAction}>
              <input type="hidden" name="callId" value={call.id} />
              <input type="hidden" name="branchId" value={branchId} />
              <button className="btn-secondary min-h-11 py-2 text-sm">تم</button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Whether phones can order now, and the switch to stop them for a while. */
function PhoneOrders({ settings }: { settings: BranchSettings }) {
  if (!settings.ordersEnabled) return null;
  const until = settings.pausedUntil && new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: settings.timezone }).format(settings.pausedUntil);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${until ? "bg-amber-500" : settings.state.open ? "bg-emerald-500" : "bg-zinc-400"}`} />
        {until ? `الطلب من الجوال متوقف حتى ${until}` : settings.state.open ? "الطلب من الجوال يعمل" : `الطلب من الجوال: ${openLine("ar", settings.state)}`}
      </p>
      <ActionForm action={pauseOrdersAction} className="flex items-center gap-2">
        <input type="hidden" name="branchId" value={settings.id} />
        {until ? (
          <>
            <input type="hidden" name="minutes" value="0" />
            <button className="btn-secondary min-h-11 py-2">شغّله الآن</button>
          </>
        ) : (
          <>
            <label>
              <span className="sr-only">مدة الإيقاف</span>
              <select name="minutes" className="input py-2">
                <option value="20">20 دقيقة</option>
                <option value="60">ساعة</option>
                <option value="720">باقي اليوم</option>
              </select>
            </label>
            <button className="btn-secondary min-h-11 py-2">أوقفه مؤقتاً</button>
          </>
        )}
      </ActionForm>
    </div>
  );
}

const CLOSED = { handed_over: "سُلّم", cancelled: "أُلغي" } as const;

async function Orders({ searchParams }: PageProps<"/dashboard/tickets">) {
  const [auth, { branch }] = await Promise.all([requireActive(), searchParams]);
  const { allowed, current } = await chooseBranch(auth, branch);
  if (!current) return <p>لا يوجد فرع متاح لحسابك. راجع المالك.</p>;
  const { establishmentId } = auth.active;
  const [tickets, calls, settings] = await Promise.all([
    listTodayTickets(getPool(), establishmentId, current.id),
    listOpenCalls(getPool(), establishmentId, current.id),
    getBranchSettings(getPool(), establishmentId, current.id),
  ]);
  const of = (...statuses: BoardTicket["status"][]) => tickets.filter((t) => statuses.includes(t.status));
  const placed = of("placed");
  // Oldest first where somebody is waiting.
  const waiting = of("waiting").reverse();
  const closed = of("handed_over", "cancelled");

  return (
    <>
      <AutoRefresh seconds={5} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">طلبات اليوم</h1>
        <OrderAlert waiting={placed.map((t) => t.id)} calls={calls.map((c) => c.id)} />
      </header>
      <BranchTabs branches={allowed} current={current.id} path="/dashboard/tickets" />
      {settings && <PhoneOrders settings={settings} />}
      <Group title="طلبات جديدة تنتظر قبولك" tickets={placed} />
      <Calls calls={calls} branchId={current.id} />
      <NewTicketForm key={current.id} branchId={current.id} />
      <Group title="قيد التحضير" tickets={waiting} empty="لا طلبات قيد التحضير." />
      <Group title="جاهزة للتسليم" tickets={of("ready", "seen").reverse()} />
      {closed.length > 0 && (
        <details className="rounded-2xl border border-zinc-200 bg-white">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 font-medium">انتهت اليوم ({closed.length})</summary>
          <ul className="divide-y divide-zinc-200 border-t border-zinc-200">
            {closed.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className="min-w-14 text-lg font-bold" dir="ltr">
                  {t.number}
                </span>
                <span className={t.status === "cancelled" ? "text-red-700" : "text-zinc-600"}>{CLOSED[t.status as keyof typeof CLOSED]}</span>
                {t.cancelReason && <span className="text-sm text-zinc-600">{t.cancelReason}</span>}
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-600">{[t.customerName, ...t.lines.map((l) => `${l.quantity}× ${l.nameAr}`)].filter(Boolean).join("، ")}</span>
                {t.total !== null && <bdi className="font-medium">{formatPrice(t.total)}</bdi>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export default function TicketsPage(props: PageProps<"/dashboard/tickets">) {
  return (
    <DashPage wide>
      <Orders {...props} />
    </DashPage>
  );
}
