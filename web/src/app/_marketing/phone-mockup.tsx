import { MarketingIcon } from "./icons";

/**
 * A drawing of the customer's order page at the moment the order is ready.
 * Built in markup, not an image, so it stays sharp and costs no download.
 * The wording mirrors the real order page (src/app/t/[token]/ticket-live.tsx).
 */
export function PhoneMockup() {
  return (
    <div
      role="img"
      aria-label="جوال العميل يعرض صفحة طلبه: طلب رقم 124 جاهز، مع إشعار على الشاشة"
      className="relative mx-auto w-64 shrink-0 sm:w-72"
    >
      <div aria-hidden="true">
        {/* Notification banner, as the phone shows it. */}
        <div className="absolute -top-5 inset-x-3 z-10 flex items-center gap-3 rounded-2xl bg-white/95 p-3 shadow-lg ring-1 ring-zinc-200 motion-safe:animate-[nudge_3s_ease-in-out_infinite]">
          <span className="flex size-9 items-center justify-center rounded-xl bg-brand text-white">
            <MarketingIcon name="bell" className="size-5" />
          </span>
          <span className="flex flex-col text-start leading-tight">
            <span className="text-xs text-zinc-500">مطعمك · الآن</span>
            <span className="text-sm font-semibold">طلبك رقم 124 جاهز</span>
          </span>
        </div>

        <div className="rounded-[2.5rem] border-8 border-zinc-900 bg-zinc-900 shadow-2xl">
          <div className="flex min-h-[30rem] flex-col items-center gap-5 rounded-[2rem] bg-white px-5 pb-8 pt-14 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-brand/10 text-lg font-bold text-brand">
              م
            </span>
            <span className="text-sm text-zinc-500">مطعمك</span>
            <span className="flex flex-col gap-1">
              <span className="text-sm text-zinc-500">رقم طلبك</span>
              <span className="text-6xl font-bold tracking-tight text-zinc-900">124</span>
            </span>
            <span className="flex items-center gap-2 rounded-full bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <MarketingIcon name="check" className="size-4" />
              طلبك جاهز! تفضّل بالاستلام
            </span>
            <span className="mt-auto w-full rounded-xl bg-brand px-4 py-3 font-semibold text-white">أنا جاي</span>
            <span className="text-xs text-zinc-400">بدون تطبيق · من متصفح الجوال</span>
          </div>
        </div>
      </div>
    </div>
  );
}
