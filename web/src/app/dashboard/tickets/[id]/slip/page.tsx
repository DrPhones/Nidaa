import type { Metadata } from "next";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";
import { DashPage } from "@/components/dash-page";
import { formatPrice } from "@/lib/price";
import { requireActive } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { withTenant } from "@/server/db/tenant";
import { appUrl } from "@/server/http";
import { getTicket, orderLines } from "@/server/tickets";
import { PrintNow } from "./print-now";

export const metadata: Metadata = { title: "ورقة الطلب" };

const TYPE = { pickup: "استلام من الفرع", car: "للسيارة" } as const;

/** A slip for an 80 mm receipt printer or a cup label: the number, what to make, and the customer's QR code. */
async function Slip({ params }: PageProps<"/dashboard/tickets/[id]/slip">) {
  const [auth, { id }] = await Promise.all([requireActive(), params]);
  if (!z.uuid().safeParse(id).success) notFound();
  const { establishmentId, role, branchId, establishmentName } = auth.active;
  const ticket = await getTicket(getPool(), establishmentId, id, role === "owner" ? undefined : { branchId: branchId ?? undefined });
  if (!ticket) notFound();
  const lines = (await withTenant(getPool(), establishmentId, (client) => orderLines(client, [id]))).get(id) ?? [];
  const qr = await QRCode.toDataURL(`${appUrl()}/t/${ticket.publicToken}`, { margin: 1, width: 360, errorCorrectionLevel: "M" });
  const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Riyadh" });
  return (
    <>
      <PrintNow />
      <article className="slip mx-auto flex w-full max-w-[72mm] flex-col items-center gap-3 rounded-lg bg-white p-4 text-center text-black ring-1 ring-zinc-200 print:max-w-none print:p-0 print:ring-0">
        <p className="font-bold">{establishmentName}</p>
        <p className="text-6xl leading-none font-black" dir="ltr">
          {ticket.number}
        </p>
        <p className="font-bold">
          {ticket.orderType === "table" ? `طاولة ${ticket.tableLabel}` : TYPE[ticket.orderType]}
          {ticket.customerName && ` · ${ticket.customerName}`}
        </p>
        {ticket.carDetails && <p>{ticket.carDetails}</p>}
        {lines.length > 0 && (
          <ul className="flex w-full flex-col gap-1.5 border-y border-dashed border-black py-3 text-start">
            {lines.map((line, i) => (
              <li key={i} className="flex gap-2">
                <span className="min-w-6 font-bold">{line.quantity}×</span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-bold">{line.nameAr}</span>
                  {line.options.length > 0 && <span className="text-sm">{line.options.map((o) => o.ar).join("، ")}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {ticket.note && <p className="w-full border border-black p-2 text-start font-bold">{ticket.note}</p>}
        {ticket.total !== null && (
          <p className="text-lg font-bold">
            <bdi>{formatPrice(ticket.total)}</bdi> {ticket.paidMethod ? "· مدفوع" : "· غير مدفوع"}
          </p>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL, nothing to optimise */}
        <img src={qr} alt={`رمز QR لمتابعة الطلب ${ticket.number}`} className="h-36 w-36" />
        <p className="text-sm">امسح الرمز لتتابع طلبك وننبّهك لما يجهز</p>
        <p className="text-xs">{time.format(ticket.createdAt)} · ليست فاتورة ضريبية</p>
      </article>
    </>
  );
}

export default function SlipPage(props: PageProps<"/dashboard/tickets/[id]/slip">) {
  return (
    <DashPage>
      <Slip {...props} />
    </DashPage>
  );
}
