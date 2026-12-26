import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { BagIcon, CarIcon, PhoneOffIcon, PrintIcon, TableIcon } from "@/components/icons";
import { formatPrice } from "@/lib/price";
import type { BoardTicket } from "@/server/tickets";
import { ticketTransitionAction } from "./actions";
import { Elapsed } from "./elapsed";

function Move({ ticket, to, children, look = "secondary", confirm, confirmLabel }: { ticket: BoardTicket; to: string; children: string; look?: "primary" | "secondary" | "quiet"; confirm?: string; confirmLabel?: string }) {
  const looks = { primary: "btn-primary", secondary: "btn-secondary", quiet: "btn-link px-1" };
  return (
    <ActionForm action={ticketTransitionAction} className="flex flex-col gap-1" confirm={confirm} confirmLabel={confirmLabel}>
      <input type="hidden" name="ticketId" value={ticket.id} />
      <input type="hidden" name="branchId" value={ticket.branchId} />
      <input type="hidden" name="to" value={to} />
      <button className={`${looks[look]} min-h-11 py-2`}>{children}</button>
    </ActionForm>
  );
}

const TYPE = { pickup: "استلام", car: "للسيارة" } as const;
const REASONS = ["نفد صنف من طلبك", "الطلبات كثيرة الآن", "نقفل بعد قليل", "لم نتمكن من التحقق من الطلب"];

/** Whether the customer will hear that the order is ready, said only when somebody has to do something about it. */
function PhoneNote({ ticket }: { ticket: BoardTicket }) {
  if (ticket.status !== "ready") return null;
  const call = ticket.customerName ? `نادِ ${ticket.customerName}` : `نادِ الرقم ${ticket.number}`;
  const problem = ticket.ringFailedAt ? "لم يصل التنبيه لجوال العميل" : ticket.phones === 0 && !ticket.ringSentAt ? "العميل لم يفعّل التنبيه" : null;
  if (!problem) return null;
  return (
    <p className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${ticket.ringFailedAt ? "bg-red-50 text-red-800" : "bg-zinc-100 text-zinc-800"}`}>
      <PhoneOffIcon size={18} />
      {problem}: {call}
    </p>
  );
}

export function OrderCard({ ticket: t }: { ticket: BoardTicket }) {
  const placed = t.status === "placed";
  const ready = t.status === "ready" || t.status === "seen";
  const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" });
  return (
    <li className={`flex flex-col gap-3 rounded-2xl border bg-white p-4 ${placed ? "border-brand ring-2 ring-brand/30" : "border-zinc-200"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-3xl font-black" dir="ltr">
            {t.number}
          </span>
          {t.customerName && <span className="font-semibold">{t.customerName}</span>}
        </div>
        <Elapsed since={(t.readyAt ?? t.acceptedAt ?? t.createdAt).getTime()} />
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-700">
        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-900">
          {t.orderType === "table" ? <TableIcon size={18} /> : t.orderType === "car" ? <CarIcon size={18} /> : <BagIcon size={18} />}
          {t.orderType === "table" ? `طاولة ${t.tableLabel}` : TYPE[t.orderType]}
        </span>
        {t.online && <span>من الجوال</span>}
        {t.isTest && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">تجربة</span>}
        {t.wantedAt && <span className="font-medium">مطلوب {time.format(t.wantedAt)}</span>}
        {t.status === "seen" && !t.comingAt && <span className="text-emerald-700">شاف التنبيه</span>}
        {t.comingAt && t.status === "seen" && <span className="font-medium text-emerald-700">في الطريق إليك</span>}
      </p>
      {t.carDetails && (
        <p className={`rounded-lg px-3 py-2 font-medium ${t.arrivedAt ? "bg-sky-100 text-sky-950" : "bg-zinc-100"}`}>
          {t.arrivedAt && "وصل: "}
          {t.carDetails}
        </p>
      )}
      {t.lines.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {t.lines.map((line, i) => (
            <li key={i} className="flex gap-2">
              <span className="min-w-7 font-bold text-brand tabular-nums">{line.quantity}×</span>
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{line.nameAr}</span>
                {line.options.length > 0 && <span className="text-sm text-zinc-600">{line.options.map((o) => o.ar).join("، ")}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {t.note && <p className="rounded-lg bg-amber-100 px-3 py-2 font-medium text-amber-950">{t.note}</p>}
      {t.total !== null && (
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p className="font-bold">
            <bdi>{formatPrice(t.total)}</bdi>
            {t.promoCode && <span className="text-sm font-normal text-zinc-600"> بكود {t.promoCode}</span>}
          </p>
          {!placed &&
            (t.paidMethod ? (
              <span className="flex items-center gap-2 text-sm font-medium text-emerald-700">
                {{ cash: "مدفوع نقداً", card: "مدفوع بالشبكة", online: "مدفوع إلكترونياً" }[t.paidMethod]}
                {t.paidMethod !== "online" && (
                  <Move ticket={t} to="unpaid" look="quiet" confirm="إلغاء تسجيل الدفع؟ يُسجَّل ذلك في سجل العمليات." confirmLabel="نعم، ألغِه">
                    تصحيح
                  </Move>
                )}
              </span>
            ) : (
              <span className="flex items-center gap-3">
                <Move ticket={t} to="cash" look="quiet">
                  دفع نقداً
                </Move>
                <Move ticket={t} to="card" look="quiet">
                  دفع بالشبكة
                </Move>
              </span>
            ))}
        </div>
      )}
      <PhoneNote ticket={t} />

      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-zinc-200 pt-3">
        {placed ? (
          <>
            <Move ticket={t} to="accept" look="primary">
              اقبل الطلب
            </Move>
            <details className="group">
              <summary className="btn-secondary flex min-h-11 cursor-pointer list-none items-center py-2">اعتذر</summary>
              <ActionForm action={ticketTransitionAction} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="ticketId" value={t.id} />
                <input type="hidden" name="branchId" value={t.branchId} />
                <input type="hidden" name="to" value="cancelled" />
                <label className="flex flex-col gap-1">
                  <span className="text-sm">السبب، ويظهر للعميل</span>
                  <select name="reason" className="input">
                    {REASONS.map((reason) => (
                      <option key={reason}>{reason}</option>
                    ))}
                  </select>
                </label>
                <button className="btn-danger min-h-11">أرسل الاعتذار</button>
              </ActionForm>
            </details>
          </>
        ) : (
          <>
            {t.status === "waiting" && (
              <Move ticket={t} to="ready" look="primary">
                جاهز
              </Move>
            )}
            {ready && (
              <Move ticket={t} to="handed_over" look="primary">
                تم التسليم
              </Move>
            )}
            {t.status === "waiting" && (
              <Move ticket={t} to="handed_over" confirm={`تسليم الطلب ${t.number} الآن؟ لن يصل للعميل تنبيه «جاهز».`} confirmLabel="نعم، تم التسليم">
                سلّمته
              </Move>
            )}
            <Move ticket={t} to="cancelled" look="quiet" confirm={`إلغاء الطلب ${t.number}؟`} confirmLabel="نعم، ألغِه">
              إلغاء
            </Move>
            <Link href={`/dashboard/tickets/${t.id}/slip`} target="_blank" className="btn-link ms-auto inline-flex min-h-11 items-center gap-1.5">
              <PrintIcon size={18} />
              ورقة الطلب
            </Link>
          </>
        )}
      </div>
    </li>
  );
}
