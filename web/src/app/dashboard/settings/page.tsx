import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { DashPage, DashTitle } from "@/components/dash-page";
import { BUSINESS, BUSINESS_KINDS } from "@/lib/business-kind";
import { formatPrice } from "@/lib/price";
import { requireOwner } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { ERASE_AFTER_DAYS } from "@/server/establishments";
import { appUrl } from "@/server/http";
import { ownSubscription, type SubscriptionStatus } from "@/server/platform-admin";
import { listStaff } from "@/server/staff";
import { cancelDeletionAction, requestDeletionAction, saveShopAction, transferOwnershipAction } from "./actions";

export const metadata: Metadata = { title: "إعدادات المنشأة" };

const STATUS: Record<SubscriptionStatus, string> = { trial: "تجربة", active: "فعّال", past_due: "ينتظر السداد", cancelled: "ملغى" };

async function Subscription({ establishmentId }: { establishmentId: string }) {
  const own = await ownSubscription(getPool(), establishmentId);
  if (!own) return null;
  const day = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeZone: "UTC" });
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
      <h2 className="text-lg font-bold">الاشتراك</h2>
      <p>
        {own.plan ? `باقة ${own.plan.nameAr}` : "بلا باقة"} · {STATUS[own.status]}
        {own.periodEndsOn && ` · حتى ${day.format(new Date(own.periodEndsOn))}`}
      </p>
      {own.invoices.length > 0 && (
        <ul className="divide-y divide-zinc-200 border-t border-zinc-200">
          {own.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4 py-3">
              <span className="flex flex-col">
                <span className="font-medium">{i.description}</span>
                <span className="text-sm text-zinc-600">
                  <bdi>{i.number}</bdi> · {day.format(new Date(i.issuedOn))}
                </span>
              </span>
              <span className="flex flex-col text-end">
                <bdi className="font-semibold">{formatPrice(i.amount)}</bdi>
                <span className={`text-sm ${i.paidAt ? "text-emerald-700" : "text-amber-800"}`}>{i.paidAt ? "مدفوعة" : i.dueOn ? `تستحق ${day.format(new Date(i.dueOn))}` : "غير مدفوعة"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Settings() {
  const auth = await requireOwner();
  const { active } = auth;
  const members = (await listStaff(getPool(), active.establishmentId)).filter((m) => m.role !== "owner");
  const card = "flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5";
  return (
    <>
      <DashTitle title="إعدادات المنشأة" />
      <section className={card}>
        <ActionForm action={saveShopAction} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-medium">اسم المنشأة</span>
            <input name="name" required maxLength={120} defaultValue={active.establishmentName} className="input" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-medium">النشاط</span>
            <span className="text-sm text-zinc-600">يغيّر الكلمات في الشاشات والمنيو. كل المزايا تعمل لكل الأنشطة.</span>
            <select name="kind" defaultValue={active.businessKind} className="input mt-1">
              {BUSINESS_KINDS.map((k) => (
                <option key={k} value={k}>
                  {BUSINESS[k].name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn-primary min-h-11 self-start">احفظ</button>
        </ActionForm>
        <p className="border-t border-zinc-200 pt-4 text-sm text-zinc-600">
          رابط المنيو ثابت لأنه مطبوع في الباركود: <bdi dir="ltr">{`${appUrl()}/m/${active.establishmentSlug}`}</bdi>
        </p>
      </section>

      <Subscription establishmentId={active.establishmentId} />

      <section className={card}>
        <div>
          <h2 className="text-lg font-bold">بياناتك</h2>
          <p className="text-zinc-600">ملف واحد فيه المنيو والطلبات والتقييمات والبطاقات وكل ما يخص منشأتك.</p>
        </div>
        {/* A plain link: the browser saves the file. */}
        <a href="/dashboard/export" download className="btn-secondary inline-flex min-h-11 items-center self-start">
          نزّل نسخة من بياناتك
        </a>
      </section>

      <section className={card}>
        <div>
          <h2 className="text-lg font-bold">نقل الملكية</h2>
          <p className="text-zinc-600">اختر عضواً من فريقك ليصير مالكاً بكل الصلاحيات.</p>
        </div>
        {members.length === 0 ? (
          <p>
            أضفه للفريق أولاً من{" "}
            <Link href="/dashboard/team" className="btn-link">
              صفحة الفريق
            </Link>
            .
          </p>
        ) : (
          <ActionForm action={transferOwnershipAction} className="flex flex-col gap-3" confirm="منح هذا العضو ملكية المنشأة؟" confirmLabel="نعم، امنحه الملكية">
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">العضو</span>
              <select name="userId" className="input" dir="ltr">
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.email}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" name="leave" className="h-5 w-5 accent-brand" />
              اخرج أنا من المنشأة بعد النقل
            </label>
            <button className="btn-secondary min-h-11 self-start">انقل الملكية</button>
          </ActionForm>
        )}
      </section>

      <section className={`${card} border-red-200`}>
        <h2 className="text-lg font-bold">حذف المنشأة</h2>
        {active.deletionRequestedAt ? (
          <ActionForm action={cancelDeletionAction} className="flex flex-col gap-3">
            <p>طلبت حذف المنشأة، وهي مخفية عن العملاء الآن.</p>
            <button className="btn-primary min-h-11 self-start">تراجع عن الحذف</button>
          </ActionForm>
        ) : (
          <ActionForm action={requestDeletionAction} className="flex flex-col gap-3">
            <p className="text-zinc-700">
              يختفي المنيو عن العملاء فوراً، وتُحذف كل البيانات نهائياً بعد {ERASE_AFTER_DAYS} يوماً. تستطيع التراجع خلالها. نزّل نسخة من بياناتك قبل ذلك.
            </p>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">للتأكيد اكتب اسم المنشأة: {active.establishmentName}</span>
              <input name="name" required maxLength={120} autoComplete="off" className="input" />
            </label>
            <button className="btn-danger min-h-11 self-start">احذف المنشأة</button>
          </ActionForm>
        )}
      </section>
    </>
  );
}

export default function SettingsPage() {
  return (
    <DashPage>
      <Settings />
    </DashPage>
  );
}
