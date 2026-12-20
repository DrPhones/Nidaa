import { MarketingIcon } from "./icons";

export type DemoStatus = "waiting" | "ready" | "coming" | "handed";

// Wording copied from the real order page (src/app/t/[token]/ticket-live.tsx)
// and the real notification (src/server/worker.ts), so the demo shows the
// product as it is.
const statusText: Record<DemoStatus, string> = {
  waiting: "قيد التحضير",
  ready: "طلبك جاهز! تفضّل بالاستلام",
  coming: "طلبك جاهز! تفضّل بالاستلام",
  handed: "تم الاستلام. بالعافية!",
};

type Props = {
  number: string;
  status: DemoStatus;
  alertsOn: boolean;
  onEnableAlerts: () => void;
  onComing: () => void;
};

/** A drawing of the customer's order page, driven by the live demo. */
export function PhoneMockup({ number, status, alertsOn, onEnableAlerts, onComing }: Props) {
  const ready = status === "ready" || status === "coming";
  // A push notification only arrives if the customer switched alerts on.
  const notified = status === "ready" && alertsOn;

  return (
    <div className="relative mx-auto w-72 shrink-0 pt-6 lg:w-80">
      <div
        aria-hidden="true"
        className={`absolute inset-x-4 top-0 z-10 flex items-center gap-3 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-zinc-200 transition duration-300 motion-reduce:transition-none ${
          notified ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-2 opacity-0"
        }`}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand text-white">
          <MarketingIcon name="bell" className="size-5" />
        </span>
        <span className="flex flex-col text-start leading-tight">
          <span className="text-sm font-semibold">طلبك جاهز: {number}</span>
          <span className="text-xs text-zinc-600">مطعمك: تفضّل باستلام طلبك.</span>
        </span>
      </div>

      <div className="rounded-[2.5rem] border-8 border-zinc-900 bg-zinc-900 shadow-2xl">
        <div className="flex min-h-[25rem] flex-col items-center gap-4 rounded-[2rem] bg-white px-5 pb-6 pt-12 text-center lg:min-h-[28rem]">
          <span className="text-sm text-zinc-500">مطعمك · رقم طلبك</span>
          <span className="text-6xl font-bold tracking-tight text-zinc-900">{number}</span>
          <span
            className={`flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ring-1 ${
              ready ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-zinc-100 text-zinc-700 ring-zinc-200"
            }`}
          >
            {ready && <MarketingIcon name="check" className="size-4" />}
            {statusText[status]}
          </span>

          <div className="mt-auto flex w-full flex-col items-center gap-2">
            {status === "waiting" &&
              (alertsOn ? (
                <p className="text-sm text-emerald-700">التنبيهات مفعّلة. نرسل لك إشعاراً لما يجهز طلبك.</p>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onEnableAlerts}
                    className="min-h-11 w-full rounded-xl bg-brand px-4 py-3 font-semibold text-white hover:bg-brand-dark"
                  >
                    نبّهني لما يجهز طلبي
                  </button>
                  <p className="text-xs text-zinc-500">للتنبيه بهذا الطلب فقط، ونحذفه بعد الاستلام.</p>
                </>
              ))}
            {status === "ready" && (
              <button
                type="button"
                onClick={onComing}
                className="min-h-11 w-full rounded-xl bg-brand px-4 py-3 font-semibold text-white hover:bg-brand-dark"
              >
                أنا جاي
              </button>
            )}
            {status === "coming" && <p className="text-sm text-zinc-600">أبلغنا الموظفين أنك في الطريق.</p>}
            <span className="text-xs text-zinc-500">بدون تطبيق · من متصفح الجوال</span>
          </div>
        </div>
      </div>
    </div>
  );
}
