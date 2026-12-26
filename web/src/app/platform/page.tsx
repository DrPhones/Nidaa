import type { Metadata } from "next";
import Link from "next/link";
import { arabicNoun, ORDERS } from "@/lib/arabic-count";
import { ActionForm } from "@/components/action-form";
import { DashPage, DashTitle } from "@/components/dash-page";
import { BUSINESS } from "@/lib/business-kind";
import { formatPrice } from "@/lib/price";
import { requirePlatformAdmin } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { listPlans, listShops, shopInvoices, type Plan } from "@/server/platform-admin";
import { addInvoiceAction, archivePlanAction, savePlanAction, saveSubscriptionAction, settleInvoiceAction, suspendAction } from "./actions";

export const metadata: Metadata = { title: "إدارة المنصة", robots: { index: false, follow: false } };

const STATUS = { trial: "تجربة", active: "فعّال", past_due: "ينتظر السداد", cancelled: "ملغى" } as const;

function PlanForm({ plan }: { plan?: Plan }) {
  return (
    <ActionForm action={savePlanAction} className="grid gap-3 sm:grid-cols-2">
      {plan && <input type="hidden" name="planId" value={plan.id} />}
      <label className="flex flex-col gap-1">الاسم بالعربي<input name="nameAr" required maxLength={60} defaultValue={plan?.nameAr} className="input" /></label>
      <label className="flex flex-col gap-1">الاسم بالإنجليزي<input name="nameEn" dir="ltr" maxLength={60} defaultValue={plan?.nameEn ?? ""} className="input" /></label>
      <label className="flex flex-col gap-1">السعر الشهري<input name="monthlyPrice" required inputMode="decimal" dir="ltr" defaultValue={plan?.monthlyPrice} className="input" /></label>
      <label className="flex flex-col gap-1">السعر السنوي (اختياري)<input name="yearlyPrice" inputMode="decimal" dir="ltr" defaultValue={plan?.yearlyPrice ?? ""} className="input" /></label>
      <label className="flex flex-col gap-1">أكثر عدد فروع (اختياري)<input name="maxBranches" inputMode="numeric" dir="ltr" maxLength={2} defaultValue={plan?.maxBranches ?? ""} className="input" /></label>
      <label className="flex min-h-11 items-center gap-3 self-end"><input type="checkbox" role="switch" name="published" defaultChecked={plan?.published} className="switch" />تظهر في صفحة الأسعار</label>
      <label className="flex flex-col gap-1">المزايا بالعربي، ميزة في كل سطر<textarea name="featuresAr" rows={4} maxLength={2000} defaultValue={plan?.featuresAr} className="input" /></label>
      <label className="flex flex-col gap-1">المزايا بالإنجليزي<textarea name="featuresEn" dir="ltr" rows={4} maxLength={2000} defaultValue={plan?.featuresEn} className="input" /></label>
      <button className="btn-primary min-h-11 justify-self-start">{plan ? "احفظ" : "أضف الباقة"}</button>
    </ActionForm>
  );
}

async function Platform({ searchParams }: PageProps<"/platform">) {
  const [auth, { shop: wanted }] = await Promise.all([requirePlatformAdmin(), searchParams]);
  const [shops, plans] = await Promise.all([listShops(getPool(), auth.userId), listPlans(getPool(), auth.userId)]);
  const open = shops.find((s) => s.id === wanted);
  const invoices = open ? await shopInvoices(getPool(), auth.userId, open.id) : [];
  const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "Asia/Riyadh" });
  const real = shops.filter((s) => !s.isDemo);
  return (
    <>
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center gap-1.5 self-start"><span aria-hidden="true">→</span> لوحة التحكم</Link>
      <DashTitle title="إدارة المنصة">ترى هنا أعداد الطلبات فقط، بلا أسماء العملاء ولا ما طلبوه.</DashTitle>

      {open && (
        <section className="flex flex-col gap-5 rounded-2xl border border-brand bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">{open.name}</h2>
            <Link href="/platform" className="btn-link inline-flex min-h-11 items-center">أغلق</Link>
          </div>
          <ActionForm key={open.id} action={saveSubscriptionAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="shopId" value={open.id} />
            <label className="flex flex-col gap-1">الباقة<select name="planId" defaultValue={open.planId ?? ""} className="input"><option value="">بلا باقة</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.nameAr}</option>)}</select></label>
            <label className="flex flex-col gap-1">الحالة<select name="status" defaultValue={open.status ?? "trial"} className="input">{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="flex flex-col gap-1">حتى تاريخ<input type="date" name="periodEndsOn" dir="ltr" defaultValue={open.periodEndsOn ?? ""} className="input" /></label>
            <button className="btn-primary min-h-11">احفظ الاشتراك</button>
          </ActionForm>
          <div className="flex flex-col gap-2 border-t border-zinc-200 pt-4">
            <h3 className="font-semibold">الفواتير</h3>
            <p className="text-sm text-zinc-600">سجل للمطالبات والسداد، وليست فواتير ضريبية.</p>
            {invoices.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 py-2">
                <span>{i.number} · {i.description} · <bdi className="font-semibold">{formatPrice(i.amount)}</bdi></span>
                {i.paidAt || i.voidAt ? <span className={i.paidAt ? "text-emerald-700" : "text-zinc-600"}>{i.paidAt ? "مدفوعة" : "ملغاة"}</span> : (
                  <span className="flex gap-3">{(["paid", "void"] as const).map((as) => (
                    <ActionForm key={as} action={settleInvoiceAction} confirm={as === "paid" ? "تسجيلها مدفوعة؟ لا يمكن التراجع." : "إلغاء الفاتورة؟"} confirmLabel="نعم"><input type="hidden" name="invoiceId" value={i.id} /><input type="hidden" name="as" value={as} /><button className="btn-link min-h-11">{as === "paid" ? "دُفعت" : "ألغِها"}</button></ActionForm>
                  ))}</span>
                )}
              </div>
            ))}
            <ActionForm action={addInvoiceAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="shopId" value={open.id} />
              <label className="flex min-w-52 flex-1 flex-col gap-1">الوصف<input name="description" required maxLength={200} className="input" /></label>
              <label className="flex flex-col gap-1">المبلغ<input name="amount" required inputMode="decimal" dir="ltr" className="input w-28" /></label>
              <label className="flex flex-col gap-1">الاستحقاق<input type="date" name="dueOn" dir="ltr" className="input" /></label>
              <button className="btn-secondary min-h-11">أضف فاتورة</button>
            </ActionForm>
          </div>
          <ActionForm action={suspendAction} className="flex flex-wrap items-end gap-3 border-t border-zinc-200 pt-4" confirm={open.suspendedAt ? undefined : `إيقاف ${open.name}؟ يختفي عن العملاء فوراً.`} confirmLabel="نعم، أوقفه">
            <input type="hidden" name="shopId" value={open.id} />
            <input type="hidden" name="suspend" value={open.suspendedAt ? "0" : "1"} />
            {open.suspendedAt ? <p className="flex-1">موقوفة: {open.suspendedReason}</p> : <label className="flex min-w-52 flex-1 flex-col gap-1">سبب الإيقاف<input name="reason" required maxLength={200} className="input" /></label>}
            <button className={open.suspendedAt ? "btn-primary min-h-11" : "btn-danger min-h-11"}>{open.suspendedAt ? "أعد تشغيلها" : "أوقف المنشأة"}</button>
          </ActionForm>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">المنشآت ({real.length})</h2>
        <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
          {shops.map((s) => (
            <li key={s.id}>
              <Link href={`/platform?shop=${s.id}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 p-4 hover:bg-zinc-50">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{s.name}{s.isDemo && <span className="text-zinc-600"> (عرض)</span>}</span>
                  <span className="text-sm text-zinc-600">{BUSINESS[s.kind].name} · <bdi>{s.ownerEmail ?? "بلا مالك"}</bdi> · منذ {day.format(s.createdAt)}</span>
                </span>
                <span className="text-sm">
                  {s.suspendedAt ? <b className="text-red-700">موقوفة</b> : s.deletionRequestedAt ? <b className="text-amber-800">طلبت الحذف</b> : s.status ? STATUS[s.status] : "بلا اشتراك"} · {s.orders30d} {arabicNoun(s.orders30d, ORDERS)} في 30 يوماً
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">الباقات</h2>
        {plans.map((p) => (
          <details key={p.id} className="rounded-2xl border border-zinc-200 bg-white px-4">
            <summary className="flex min-h-12 cursor-pointer items-center font-semibold">{p.nameAr} · {formatPrice(p.monthlyPrice)} شهرياً{!p.published && " · غير منشورة"}</summary>
            <div className="flex flex-col gap-3 pb-4"><PlanForm plan={p} /><ActionForm action={archivePlanAction} confirm="أرشفة الباقة؟ المشتركون فيها يبقون عليها." confirmLabel="نعم"><input type="hidden" name="planId" value={p.id} /><button className="btn-link min-h-11 text-red-700">أرشف الباقة</button></ActionForm></div>
          </details>
        ))}
        <details className="rounded-2xl border border-dashed border-zinc-300 px-4"><summary className="flex min-h-12 cursor-pointer items-center font-semibold">باقة جديدة</summary><div className="pb-4"><PlanForm /></div></details>
      </section>
    </>
  );
}

export default function PlatformPage(props: PageProps<"/platform">) {
  return <DashPage wide><Platform {...props} /></DashPage>;
}
