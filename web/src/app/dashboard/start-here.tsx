import Link from "next/link";
import { getPool } from "@/server/db/pool";
import { getSetupProgress } from "@/server/setup-progress";
import { qrPrinted } from "./qr-printed";

type Step = { done: boolean; todo: string; doneText: string; href: string };

/**
 * «ابدأ من هنا»: the first things to do after signing up, ticked from the
 * establishment's real data. Disappears once every step is done.
 */
export async function StartHere({ establishmentId }: { establishmentId: string }) {
  const [progress, printed] = await Promise.all([getSetupProgress(getPool(), establishmentId), qrPrinted(establishmentId)]);
  const steps: Step[] = [
    { done: progress.hasItems, todo: "أضف أصناف المنيو", doneText: "أضفت أصناف المنيو", href: "/dashboard/menu" },
    { done: progress.hasPublishedItem, todo: "انشر المنيو للعملاء", doneText: "نشرت المنيو", href: "/dashboard/menu" },
    { done: printed, todo: "اطبع باركود المنيو", doneText: "طبعت باركود المنيو", href: "/dashboard/menu/qr" },
    { done: progress.takesOrders, todo: "شغّل الطلب من الجوال", doneText: "شغّلت الطلب من الجوال", href: "/dashboard/ordering" },
    { done: progress.hasTicket, todo: "أنشئ أول طلب", doneText: "أنشأت أول طلب", href: "/dashboard/tickets" },
    { done: progress.hasScreen, todo: "اربط شاشة التحضير أو الصالة", doneText: "ربطت شاشة", href: "/dashboard/screens" },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  return (
    <section aria-labelledby="start-here" className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-4">
      <h2 id="start-here" className="text-lg font-semibold">
        ابدأ من هنا
      </h2>
      <p className="text-sm text-zinc-600">
        أنجزت {done} من {steps.length} خطوات.
      </p>
      <ol className="flex list-decimal flex-col ps-6 marker:text-zinc-600">
        {steps.map((s, i) => (
          <li key={s.href + i} className="min-h-11 py-0.5">
            {s.done ? (
              <span className="inline-flex min-h-11 items-center gap-1.5 text-zinc-600">
                <span aria-hidden="true" className="text-emerald-700">
                  ✓
                </span>
                {s.doneText}
                <span className="sr-only"> (تم)</span>
              </span>
            ) : (
              <Link href={s.href} className="btn-link inline-flex min-h-11 items-center text-base">
                {s.todo}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
