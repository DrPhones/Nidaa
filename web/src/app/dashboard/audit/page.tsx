import type { Metadata } from "next";
import { arabicNoun, DEVICES } from "@/lib/arabic-count";
import { DashPage, DashTitle } from "@/components/dash-page";
import { AUDIT_PAGE_SIZE, listAuditEvents, type AuditEvent } from "@/server/audit";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";

export const metadata: Metadata = { title: "سجل العمليات" };

const ROLE: Record<string, string> = { owner: "مالك", branch_manager: "مدير فرع", cashier: "كاشير" };
const PAID: Record<string, string> = { cash: "نقداً", card: "بالشبكة", online: "إلكترونياً" };

function describe({ action, details: d }: AuditEvent): string {
  const role = (value: unknown) => ROLE[String(value)] ?? String(value);
  switch (action) {
    case "staff.added":
      return `أُضيف ${d.email ?? "مستخدم"} (${role(d.role)})`;
    case "staff.removed":
      return `أُزيل ${d.email ?? "مستخدم"} (${role(d.role)})`;
    case "staff.role_changed":
      return `تغيّر دور ${d.email ?? "مستخدم"} من ${role(d.from)} إلى ${role(d.to)}`;
    case "item.price_changed":
      return `سعر «${d.name}» من ${d.from} إلى ${d.to} ر.س`;
    case "reward.redeemed":
      return `صُرفت مكافأة: ${d.reward}`;
    case "shop.renamed":
      return `تغيّر اسم المنشأة من «${d.from}» إلى «${d.to}»`;
    case "shop.deletion_requested":
      return "طُلب حذف المنشأة";
    case "shop.deletion_cancelled":
      return "أُلغي طلب حذف المنشأة";
    case "branch.closed":
      return `أُغلق ${d.name}`;
    case "branch.reopened":
      return `أُعيد فتح ${d.name}`;
    case "order.payment_changed":
      return `دفع الطلب ${d.number}${d.total ? ` (${d.total} ر.س)` : ""}: من ${PAID[String(d.from)] ?? d.from} إلى ${d.to ? (PAID[String(d.to)] ?? d.to) : "غير مدفوع"}`;
    case "campaign.sent":
      return `أُرسلت رسالة «${d.title}» إلى ${d.recipients} ${arabicNoun(Number(d.recipients), DEVICES)}`;
  }
}

async function Audit() {
  const auth = await requireOwner();
  const events = await listAuditEvents(getPool(), auth.active.establishmentId);
  const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
  return (
    <>
      <DashTitle title="سجل العمليات">
        من غيّر ماذا ومتى: الفريق، والأسعار، والدفع، والمكافآت، والرسائل. آخر {AUDIT_PAGE_SIZE} عملية بتوقيت الرياض، ولا يمكن تعديله أو حذفه.
      </DashTitle>
      {events.length === 0 ? (
        <p className="text-zinc-600">لا عمليات بعد.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
          {events.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 p-4">
              <span>{describe(e)}</span>
              <span className="text-sm text-zinc-600">
                {time.format(e.createdAt)}
                {e.actorEmail && (
                  <>
                    {" "}
                    · <bdi>{e.actorEmail}</bdi>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function AuditPage() {
  return (
    <DashPage>
      <Audit />
    </DashPage>
  );
}
