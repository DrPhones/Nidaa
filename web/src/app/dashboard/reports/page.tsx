import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireOwner } from "@/server/dal";
import { RATINGS, arabicCount, durationParts, formatDuration } from "@/lib/arabic-count";
import { getPool } from "@/server/db/pool";
import { listBranches } from "@/server/establishments";
import { loyaltyStats } from "@/server/loyalty";
import { getGoogleReviewUrl, listRecentRatings } from "@/server/ratings";
import { getReport } from "@/server/reports";
import { BarChart } from "./bar-chart";
import { GoogleReviewForm } from "./google-review-form";

export const metadata: Metadata = { title: "التقارير" };

// Western digits (0-9) everywhere in the dashboard, as on the audit page.
const dateFormat = new Intl.DateTimeFormat("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });

function Stat({ label, value, unit, hint }: { label: string; value: string; unit?: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-zinc-200 bg-white p-4">
      <span className="text-sm text-zinc-600">{label}</span>
      <span className="flex items-baseline gap-1.5">
        <span className="text-3xl font-bold" dir="ltr">
          {value}
        </span>
        {unit && <span className="text-sm text-zinc-600">{unit}</span>}
      </span>
      {hint && <span className="text-xs text-zinc-600">{hint}</span>}
    </div>
  );
}

/** A duration stat: seconds under a minute («45 ثانية»), otherwise minutes («4.2 دقيقة»). */
function DurationStat({ label, seconds, hint }: { label: string; seconds: number | null; hint?: string }) {
  const { value, unit } = durationParts(seconds);
  return <Stat label={label} value={value} unit={unit} hint={hint} />;
}

async function Reports({ searchParams }: { searchParams: Promise<{ branch?: string | string[] }> }) {
  const auth = await requireOwner();
  const { branch } = await searchParams;
  const pool = getPool();
  const establishmentId = auth.active.establishmentId;
  const branches = await listBranches(pool, establishmentId);
  const current = branches.find((b) => b.id === branch);
  const [report, ratings, googleUrl, loyalty] = await Promise.all([
    getReport(pool, establishmentId, { branchId: current?.id }),
    listRecentRatings(pool, establishmentId, 20),
    getGoogleReviewUrl(pool, establishmentId),
    loyaltyStats(pool, establishmentId, 90),
  ]);
  const tab = (id: string | undefined, name: string) => (
    <Link
      key={id ?? "all"}
      href={id ? `/dashboard/reports?branch=${id}` : "/dashboard/reports"}
      className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm ${current?.id === id ? "bg-brand text-white" : "bg-zinc-100 text-zinc-700"}`}
    >
      {name}
    </Link>
  );
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">التقارير</h1>
        <p className="text-sm text-zinc-600">
          آخر {report.days} يوم عمل، بتوقيت كل فرع ويوم العمل يبدأ من الساعة التي حددها الفرع. لا تشمل طلبات التجربة.
        </p>
        {branches.length > 1 && (
          <nav className="flex flex-wrap gap-2">{[tab(undefined, "كل الفروع"), ...branches.map((b) => tab(b.id, b.name))]}</nav>
        )}
      </header>

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="الطلبات" value={String(report.orders)} hint={`الملغى: ${report.cancelled}`} />
        <DurationStat
          label="متوسط التحضير"
          seconds={report.prepAvgSeconds}
          hint={report.prepMedianSeconds === null ? undefined : `الوسيط ${formatDuration(report.prepMedianSeconds)}`}
        />
        <DurationStat label="انتظار الاستلام" seconds={report.pickupAvgSeconds} hint="من «جاهز» إلى التسليم" />
        <Stat
          label="متوسط التقييم"
          value={report.ratings.average === null ? "—" : report.ratings.average.toFixed(1)}
          unit={report.ratings.average === null ? undefined : "من 5"}
          hint={report.ratings.count === 0 ? "لا تقييمات بعد" : arabicCount(report.ratings.count, RATINGS)}
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <Stat label="بطاقات الأختام" value={String(loyalty.cards)} hint="كل الفروع" />
        <Stat label="بطاقات نشطة" value={String(loyalty.activeCards)} hint="خُتمت آخر 90 يوماً" />
        <Stat label="مكافآت صُرفت" value={String(loyalty.redemptions)} hint="آخر 90 يوماً" />
      </section>

      <section className="grid gap-6 rounded-xl border border-zinc-200 bg-white p-4 md:grid-cols-2">
        <BarChart
          title="ساعات الذروة"
          unit="طلب"
          labelEvery={3}
          bars={report.byHour.map((value, hour) => ({ label: String(hour).padStart(2, "0"), value }))}
        />
        <BarChart
          title="التقييمات"
          unit="تقييم"
          bars={report.ratings.byStars.map((value, i) => ({ label: `${i + 1}★`, value }))}
        />
        <div className="md:col-span-2">
          <BarChart
            title="الطلبات يومياً"
            unit="طلب"
            labelEvery={Math.max(1, Math.ceil(report.byDay.length / 10))}
            bars={report.byDay.map((d) => ({ label: d.date.slice(5), value: d.orders }))}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">ملاحظات العملاء</h2>
        <p className="text-sm text-zinc-600">
          تظهر لك وحدك ولا تُنشر، وتُحذف بعد 90 يوماً. نعرض رابط قوقل لكل عميل بعد تقييمه مهما كان تقييمه، التزاماً بسياسة قوقل.
        </p>
        <GoogleReviewForm current={googleUrl} />
        <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
          {ratings.map((r, i) => (
            <li key={i} className="flex flex-col gap-1 p-3">
              <span className="text-sm">
                <span className="text-amber-500" aria-label={`${r.stars} من 5`}>
                  {"★".repeat(r.stars)}
                  <span className="text-zinc-300">{"★".repeat(5 - r.stars)}</span>
                </span>{" "}
                · طلب {r.number} · {r.branchName} · {dateFormat.format(r.createdAt)}
              </span>
              {r.comment && <span className="text-zinc-800">{r.comment}</span>}
            </li>
          ))}
          {ratings.length === 0 && <li className="p-3 text-sm text-zinc-500">لا تقييمات بعد.</li>}
        </ul>
      </section>
    </div>
  );
}

export default function ReportsPage({ searchParams }: PageProps<"/dashboard/reports">) {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 p-6">
      <Link href="/dashboard" className="btn-link inline-flex min-h-11 items-center self-start">
        → لوحة التحكم
      </Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">جارٍ التحميل…</p>}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
