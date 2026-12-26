import type { Metadata } from "next";
import Link from "next/link";
import { DashPage, DashTitle } from "@/components/dash-page";
import { StarIcon } from "@/components/icons";
import { ORDERS, RATINGS, arabicCount, durationParts, formatDuration } from "@/lib/arabic-count";
import { halalas } from "@/lib/cart";
import { formatPrice } from "@/lib/price";
import { chooseBranch } from "@/server/branch-choice";
import { requireManager } from "@/server/dal";
import { getPool } from "@/server/db/pool";
import { loyaltyStats } from "@/server/loyalty";
import { getGoogleReviewUrl, listRecentRatings } from "@/server/ratings";
import { getReport, type Report } from "@/server/reports";
import { BarChart } from "./bar-chart";
import { GoogleReviewForm } from "./google-review-form";
import { PRESETS, readRange } from "./range";

export const metadata: Metadata = { title: "التقارير" };

// Western digits (0-9) everywhere in the dashboard, as on the audit page.
const dateFormat = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

function Stat({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 bg-white p-4">
      <span className="text-sm text-zinc-600">{label}</span>
      <span className="flex items-baseline gap-1.5">
        <bdi className="text-2xl font-bold">{value}</bdi>
        {unit && <span className="text-sm text-zinc-600">{unit}</span>}
      </span>
      {hint && <span className="text-sm text-zinc-600">{hint}</span>}
    </div>
  );
}

/** A duration stat: seconds under a minute («45 ثانية»), otherwise minutes («4.2 دقيقة»). */
function DurationStat({ label, seconds, hint }: { label: string; seconds: number | null; hint?: string }) {
  const { value, unit } = durationParts(seconds);
  return <Stat label={label} value={value} unit={unit} hint={hint} />;
}

/** Each kind of order as a share of all of them. */
function Types({ report }: { report: Report }) {
  const all = report.byType.pickup + report.byType.table + report.byType.car;
  if (all === 0) return null;
  const rows = [
    { name: "استلام", n: report.byType.pickup },
    { name: "على الطاولة", n: report.byType.table },
    { name: "للسيارة", n: report.byType.car },
  ].filter((r) => r.n > 0);
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-semibold">طريقة الاستلام</h3>
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.name} className="flex flex-col gap-1">
            <span className="flex justify-between">
              <span>{r.name}</span>
              <span className="tabular-nums">
                {r.n} ({Math.round((r.n / all) * 100)}%)
              </span>
            </span>
            <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-zinc-200">
              <span className="block h-full rounded-full bg-brand" style={{ width: `${(r.n / all) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
      {report.onlineOrders > 0 && (
        <p className="text-sm text-zinc-600">
          من الجوال {arabicCount(report.onlineOrders, ORDERS)}{report.onlineCancelled > 0 && `، وأُلغي منها قبل التحضير ${report.onlineCancelled}`}.
        </p>
      )}
    </div>
  );
}

async function Reports({ searchParams }: PageProps<"/dashboard/reports">) {
  const [auth, search] = await Promise.all([requireManager(), searchParams]);
  const owner = auth.active.role === "owner";
  const pool = getPool();
  const { establishmentId } = auth.active;
  const { allowed, current: chosen } = await chooseBranch(auth, search.branch);
  if (!owner && !chosen) return <p>لا يوجد فرع متاح لحسابك. راجع المالك.</p>;
  // An owner starts with all branches together; a manager's report is always their own branch.
  const branch = owner ? allowed.find((b) => b.id === search.branch) : chosen!;
  const range = readRange(search);
  const [report, ratings, googleUrl, loyalty] = await Promise.all([
    getReport(pool, establishmentId, { branchId: branch?.id, range }),
    listRecentRatings(pool, establishmentId, 20, branch?.id),
    owner ? getGoogleReviewUrl(pool, establishmentId) : null,
    owner && !branch ? loyaltyStats(pool, establishmentId, 90) : null,
  ]);
  const link = (part: { branch?: string | null; days?: number }) => {
    const query = new URLSearchParams();
    const b = part.branch === undefined ? branch?.id : part.branch;
    if (b) query.set("branch", b);
    if (part.days) query.set("days", String(part.days));
    else if ("from" in range) {
      query.set("from", range.from);
      query.set("to", range.to);
    } else query.set("days", String(range.days));
    return `/dashboard/reports?${query}`;
  };
  const chip = (on: boolean) => `inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium ${on ? "border-brand bg-brand text-white" : "border-zinc-300 bg-white hover:border-brand"}`;
  const hasSales = halalas(report.sales.total) > 0;
  return (
    <>
      <DashTitle title="التقارير">بتوقيت كل فرع وبيوم عمله. لا تشمل طلبات التجربة.</DashTitle>
      <div className="flex flex-col gap-3">
        {owner && allowed.length > 1 && (
          <nav aria-label="الفرع" className="flex flex-wrap gap-2">
            {[{ id: null, name: "كل الفروع" }, ...allowed].map((b) => (
              <Link key={b.id ?? "all"} href={link({ branch: b.id })} aria-current={(branch?.id ?? null) === b.id ? "true" : undefined} className={chip((branch?.id ?? null) === b.id)}>
                {b.name}
              </Link>
            ))}
          </nav>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <nav aria-label="الفترة" className="flex flex-wrap gap-2">
            {PRESETS.map((p) => {
              const on = !("from" in range) && range.days === p.days;
              return (
                <Link key={p.days} href={link({ days: p.days })} aria-current={on ? "true" : undefined} className={chip(on)}>
                  {p.name}
                </Link>
              );
            })}
          </nav>
          <form className="flex flex-wrap items-end gap-2">
            {branch && <input type="hidden" name="branch" value={branch.id} />}
            <label className="flex items-center gap-2 text-sm">
              من
              <input type="date" name="from" required dir="ltr" defaultValue={"from" in range ? range.from : ""} className="input w-40 py-2" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              إلى
              <input type="date" name="to" required dir="ltr" defaultValue={"from" in range ? range.to : ""} className="input w-40 py-2" />
            </label>
            <button className="btn-secondary min-h-11 py-2 text-sm">اعرض</button>
          </form>
        </div>
      </div>

      <section aria-label="ملخص الفترة" className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-200 lg:grid-cols-3">
        <Stat label="المبيعات" value={hasSales ? formatPrice(report.sales.total) : "—"} hint={hasSales ? `الطلبات المسلّمة بمبلغ: ${report.sales.orders}` : "تُحسب من الطلبات التي عليها مبلغ"} />
        <Stat
          label="متوسط الطلب"
          value={report.sales.average ? formatPrice(report.sales.average) : "—"}
          hint={halalas(report.sales.discounts) > 0 ? `الخصومات ${formatPrice(report.sales.discounts)}` : undefined}
        />
        <Stat label="الطلبات" value={String(report.orders)} hint={`الملغى: ${report.cancelled}`} />
        <DurationStat label="متوسط التحضير" seconds={report.prepAvgSeconds} hint={report.prepMedianSeconds === null ? undefined : `الوسيط ${formatDuration(report.prepMedianSeconds)}`} />
        <DurationStat label="انتظار الاستلام" seconds={report.pickupAvgSeconds} hint="من «جاهز» إلى التسليم" />
        <Stat
          label="التقييم"
          value={report.ratings.average === null ? "—" : report.ratings.average.toFixed(1)}
          unit={report.ratings.average === null ? undefined : "من 5"}
          hint={report.ratings.count === 0 ? "لا تقييمات في الفترة" : arabicCount(report.ratings.count, RATINGS)}
        />
      </section>

      {report.orders > 0 && (
        <section className="grid gap-8 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 md:grid-cols-2">
          {report.topItems.length > 0 && (
            <div className="flex flex-col gap-3">
              <h3 className="font-semibold">الأكثر طلباً</h3>
              <table className="w-full">
                <thead className="sr-only">
                  <tr>
                    <th>الصنف</th>
                    <th>العدد</th>
                    <th>المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {report.topItems.map((item) => (
                    <tr key={item.name}>
                      <td className="py-2">{item.name}</td>
                      <td className="px-3 py-2 text-end font-semibold tabular-nums">{item.quantity}</td>
                      <td className="py-2 text-end text-sm whitespace-nowrap text-zinc-600">
                        <bdi>{formatPrice(item.revenue)}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Types report={report} />
          <BarChart title="ساعات الذروة" unit="طلب" labelEvery={3} bars={report.byHour.map((value, hour) => ({ label: String(hour).padStart(2, "0"), value }))} />
          <BarChart title="التقييمات" unit="تقييم" bars={report.ratings.byStars.map((value, i) => ({ label: String(i + 1), value }))} />
          {report.byDay.length > 1 && (
            <div className="md:col-span-2">
              <BarChart title="الطلبات يومياً" unit="طلب" labelEvery={Math.max(1, Math.ceil(report.byDay.length / 10))} bars={report.byDay.map((d) => ({ label: d.date.slice(5), value: d.orders }))} />
            </div>
          )}
        </section>
      )}

      {loyalty && loyalty.cards > 0 && (
        <section className="flex flex-col gap-1 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
          <h2 className="text-lg font-bold">العملاء الذين يرجعون</h2>
          <p>
            خلال 90 يوماً استخدم بطاقته {loyalty.activeCards} من أصل {loyalty.cards}، ورجع منهم أكثر من مرة {loyalty.returning}، وصُرفت {loyalty.redemptions} مكافأة.
          </p>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">ملاحظات العملاء</h2>
        <p className="text-zinc-600">تظهر لك ولا تُنشر، وتُحذف بعد 90 يوماً.</p>
        {ratings.length === 0 ? (
          <p>لا تقييمات بعد. يقيّم العميل من صفحة طلبه بعد التسليم.</p>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {ratings.map((r, i) => (
              <li key={i} className="flex flex-col gap-1 p-4">
                <span className="flex flex-wrap items-center gap-x-3 text-sm text-zinc-600">
                  <span role="img" aria-label={`${r.stars} من 5`} className="flex">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <StarIcon key={n} size={18} className={n <= r.stars ? "text-amber-500" : "text-zinc-300"} />
                    ))}
                  </span>
                  طلب {r.number} · {r.branchName} · {dateFormat.format(r.createdAt)}
                </span>
                {r.comment && <span>{r.comment}</span>}
              </li>
            ))}
          </ul>
        )}
        {owner && (
          <div className="flex flex-col gap-2 pt-2">
            <GoogleReviewForm current={googleUrl} />
            <p className="text-sm text-zinc-600">يظهر الرابط لكل عميل بعد تقييمه مهما كان تقييمه، التزاماً بسياسة قوقل.</p>
          </div>
        )}
      </section>
    </>
  );
}

export default function ReportsPage(props: PageProps<"/dashboard/reports">) {
  return (
    <DashPage wide>
      <Reports {...props} />
    </DashPage>
  );
}
