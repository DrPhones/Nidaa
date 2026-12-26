import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { resetDemoAction } from "@/app/demo/actions";

/** Says plainly that this shop is made up, and puts it back to its start before the next showing. */
export function DemoBar({ slug }: { slug: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 bg-sky-100 px-6 py-2 text-sky-950 print:hidden">
      <p className="text-sm font-medium">نسخة عرض ببيانات تجريبية. جرّب كل شيء، ثم أعد ضبطها.</p>
      <div className="flex flex-wrap items-center gap-x-5">
        <Link href={`/demo#${slug}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
          كل صفحات العرض
        </Link>
        <ActionForm action={resetDemoAction} className="flex items-center gap-3" confirm="إعادة ضبط العرض؟ تُحذف الطلبات والتعديلات الحالية." confirmLabel="نعم، أعد الضبط">
          <button className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">أعد ضبط العرض</button>
        </ActionForm>
      </div>
    </div>
  );
}
