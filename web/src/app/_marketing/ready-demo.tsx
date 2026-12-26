"use client";

import { useRef, useState } from "react";
import { PhoneMockup, type DemoStatus } from "./phone-mockup";

const START_NUMBER = 124;

// Status words copied from the real orders page (src/app/dashboard/tickets/page.tsx).
const statusLabel: Record<DemoStatus, string> = {
  waiting: "قيد التحضير",
  ready: "جاهز، بانتظار العميل",
  coming: "العميل جاي",
  handed: "تم التسليم",
};

const action: Record<DemoStatus, { label: string; next: DemoStatus }> = {
  waiting: { label: "جاهز", next: "ready" },
  ready: { label: "تم التسليم", next: "handed" },
  coming: { label: "تم التسليم", next: "handed" },
  handed: { label: "طلب جديد", next: "waiting" },
};

function cashierNote(status: DemoStatus, number: number, alertsOn: boolean): string {
  switch (status) {
    case "waiting":
      return alertsOn
        ? `سجّلت طلب ${number} فطلع باركوده، والعميل مسحه وفعّل التنبيه. لما يخلص المطبخ اضغط:`
        : `سجّلت طلب ${number} فطلع باركوده، والعميل مسحه وصفحة طلبه مفتوحة. لما يخلص المطبخ اضغط:`;
    case "ready":
      return alertsOn
        ? "وصل التنبيه لجوال العميل، ويتكرر بعد دقيقة إذا ما شافه."
        : "صفحة الطلب تحدّثت عند العميل. ما فعّل التنبيه، فيشوف إن طلبه جاهز إذا الصفحة مفتوحة.";
    case "coming":
      return "العميل ضغط «أنا جاي» وهو في الطريق.";
    case "handed":
      return "انتهى الطلب. صفحة الطلب تطلب من العميل يقيّم، وإذا عنده بطاقة أختام على نفس الجوال ينضاف لها ختم.";
  }
}

export function ReadyDemo() {
  const [status, setStatus] = useState<DemoStatus>("waiting");
  const [number, setNumber] = useState(START_NUMBER);
  const [alertsOn, setAlertsOn] = useState(false);
  // The phone's buttons disappear once tapped; keep keyboard focus in the demo.
  const actionRef = useRef<HTMLButtonElement>(null);
  const note = cashierNote(status, number, alertsOn);

  function act() {
    const next = action[status].next;
    if (next === "waiting") {
      setNumber((n) => n + 1);
      setAlertsOn(false);
    }
    setStatus(next);
  }

  return (
    <div className="grid items-center gap-8 lg:grid-cols-[1fr_auto] lg:gap-16">
      <div className="rounded-[2rem] border-[10px] border-zinc-800 bg-white p-5 shadow-xl sm:p-6">
        <p className="text-sm font-medium text-zinc-500">شاشة الطلبات عند الكاشير · مثال</p>
        <div className="mt-4 flex items-center justify-between gap-4 rounded-xl bg-zinc-50 px-4 py-3 ring-1 ring-zinc-200">
          <span className="text-xl font-semibold">طلب {number}</span>
          <span
            className={`whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium ${
              status === "waiting"
                ? "bg-zinc-200 text-zinc-800"
                : status === "handed"
                  ? "bg-zinc-100 text-zinc-700"
                  : "bg-emerald-100 text-emerald-900"
            }`}
          >
            {statusLabel[status]}
          </span>
        </div>
        <p className="mt-4 min-h-12 text-zinc-700">{note}</p>
        <button ref={actionRef} type="button" onClick={act} className="btn-primary mt-4 min-h-12 w-full text-lg">
          {action[status].label}
        </button>
        <p className="mt-3 text-sm text-zinc-500">يحاكي التطبيق داخل هذه الصفحة فقط، ولا يرسل تنبيهاً حقيقياً.</p>
      </div>

      <figure className="order-first flex flex-col items-center gap-3 lg:order-none">
        <PhoneMockup
          number={String(number)}
          status={status}
          alertsOn={alertsOn}
          onEnableAlerts={() => {
            setAlertsOn(true);
            actionRef.current?.focus();
          }}
          onComing={() => {
            setStatus("coming");
            actionRef.current?.focus();
          }}
        />
        <figcaption className="text-sm text-zinc-600">جوال العميل · مثال</figcaption>
      </figure>

      <p aria-live="polite" className="sr-only">
        طلب {number}: {statusLabel[status]}. {note}
      </p>
    </div>
  );
}
