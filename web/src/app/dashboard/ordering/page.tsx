import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { BranchTabs } from "@/components/branch-tabs";
import { DashPage, DashTitle } from "@/components/dash-page";
import { ORDER_TYPE_NAME, ORDER_TYPES } from "@/lib/business-kind";
import { openLine } from "@/lib/customer-text";
import { chooseBranch } from "@/server/branch-choice";
import { getBranchSettings } from "@/server/branch-settings";
import { requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { saveOrderingAction } from "./actions";
import { HoursForm } from "./hours-form";

export const metadata: Metadata = { title: "الطلب من الجوال" };

const TYPE_HINT = {
  pickup: "يطلب من جواله ويستلم من الفرع.",
  table: "يمسح باركود طاولته ويطلب منها. أضف الطاولات واطبع باركودها من صفحة «الطاولات».",
  car: "يكتب وصف سيارته، ويخبرك من صفحته لما يوصل.",
} as const;

async function Ordering({ searchParams }: PageProps<"/dashboard/ordering">) {
  const [auth, { branch }] = await Promise.all([requireManager(), searchParams]);
  const { allowed, current } = await chooseBranch(auth, branch);
  const settings = current && (await getBranchSettings(getPool(), auth.active.establishmentId, current.id));
  if (!current || !settings) return <p>لا يوجد فرع متاح لحسابك. راجع المالك.</p>;
  return (
    <>
      <DashTitle title="الطلب من الجوال">العميل يطلب من المنيو مباشرة، ويصل طلبه لشاشة الطلبات، ويدفع لك عند الاستلام.</DashTitle>
      <BranchTabs branches={allowed} current={current.id} path="/dashboard/ordering" />

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <ActionForm key={current.id} action={saveOrderingAction} className="flex flex-col gap-5">
          <input type="hidden" name="branchId" value={current.id} />
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
            <span className="text-lg font-bold">استقبل الطلبات من الجوال</span>
            <input type="checkbox" role="switch" name="enabled" defaultChecked={settings.ordersEnabled} className="switch" />
          </label>
          <fieldset className="flex flex-col gap-1 border-t border-zinc-200 pt-4">
            <legend className="font-semibold">طرق الاستلام</legend>
            {ORDER_TYPES.map((type) => (
              <label key={type} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                <input type="checkbox" name="types" value={type} defaultChecked={settings.orderTypes.includes(type)} className="mt-0.5 h-5 w-5 accent-brand" />
                <span className="flex flex-col">
                  <span className="font-medium">{ORDER_TYPE_NAME[type].ar}</span>
                  <span className="text-sm text-zinc-600">{TYPE_HINT[type]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 border-t border-zinc-200 pt-4">
            <input type="checkbox" name="autoAccept" defaultChecked={settings.autoAccept} className="mt-0.5 h-5 w-5 accent-brand" />
            <span className="flex flex-col">
              <span className="font-medium">اقبل الطلبات تلقائياً</span>
              <span className="text-sm text-zinc-600">يدخل الطلب التحضير فوراً. بدونها ينتظر الطلب أن يقبله الموظف أو يعتذر عنه.</span>
            </span>
          </label>
          <label className="flex flex-col gap-1 border-t border-zinc-200 pt-4">
            <span className="font-medium">وقت التحضير المعتاد بالدقائق (اختياري)</span>
            <span className="text-sm text-zinc-600">يظهر للعميل كوقت متوقع، وتتلون به الطلبات المتأخرة على شاشة التحضير.</span>
            <input name="prepMinutes" inputMode="numeric" dir="ltr" maxLength={3} defaultValue={settings.prepMinutes ?? ""} className="input mt-1 w-28 text-center" placeholder="15" />
          </label>
          <button className="btn-primary min-h-11 self-start">احفظ</button>
        </ActionForm>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <div>
          <h2 className="text-lg font-bold">أوقات العمل</h2>
          <p className="text-sm text-zinc-600">
            تظهر في المنيو، ولا تصل طلبات من الجوال خارجها. الآن: {openLine("ar", settings.state)}.
          </p>
        </div>
        <HoursForm key={current.id} branchId={current.id} hours={settings.hours} />
      </section>
      <p className="text-sm text-zinc-600">
        لإيقاف الطلبات مؤقتاً وقت الزحمة استخدم زر الإيقاف في{" "}
        <Link href="/dashboard/tickets" className="btn-link">
          صفحة الطلبات
        </Link>
        .
      </p>
    </>
  );
}

export default function OrderingPage(props: PageProps<"/dashboard/ordering">) {
  return (
    <DashPage>
      <Ordering {...props} />
    </DashPage>
  );
}
