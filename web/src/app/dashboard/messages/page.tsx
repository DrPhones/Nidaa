import type { Metadata } from "next";
import { arabicNoun, DEVICES } from "@/lib/arabic-count";
import { DashPage, DashTitle } from "@/components/dash-page";
import { campaignStatus } from "@/server/campaigns";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { CampaignForm } from "./campaign-form";

export const metadata: Metadata = { title: "رسائل العملاء" };

async function Messages() {
  const auth = await requireOwner();
  const { subscribers, canSend, recent } = await campaignStatus(getPool(), auth.active.establishmentId);
  const time = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
  return (
    <>
      <DashTitle title="رسائل العملاء">
        إشعار مجاني يصل جوال العملاء الذين فعّلوا رسائلك من بطاقتهم. رسالة واحدة في اليوم، ولكل عميل أن يوقفها متى شاء.
      </DashTitle>
      <p className="font-medium">
        {subscribers === 0 ? "لم يفعّل أحد الرسائل بعد. يفعّلها العميل بنفسه من صفحة بطاقته." : `يستقبل رسائلك الآن: ${subscribers}`}
      </p>
      {!canSend && <p className="rounded-xl bg-zinc-100 px-4 py-3">أرسلت رسالة خلال آخر 24 ساعة. تستطيع إرسال التالية بعدها.</p>}
      <CampaignForm shop={auth.active.establishmentName} subscribers={subscribers} disabled={!canSend || subscribers === 0} />
      {recent.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">ما أرسلته</h2>
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {recent.map((c) => (
              <li key={c.id} className="flex flex-col gap-0.5 p-4">
                <span className="font-semibold">{c.title}</span>
                <span>{c.body}</span>
                <span className="text-sm text-zinc-600">
                  {time.format(c.createdAt)} · وصلت {c.sent} من {c.recipients} {arabicNoun(c.recipients, DEVICES)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function MessagesPage() {
  return (
    <DashPage>
      <Messages />
    </DashPage>
  );
}
