"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chime, unlockSound } from "@/components/chime";
import { CarIcon, CheckIcon } from "@/components/icons";
import type { OrderType } from "@/lib/business-kind";
import { CUSTOMER_TEXT, type CustomerText } from "@/lib/customer-text";
import type { Lang } from "@/lib/i18n";
import { UNANSWERED_REASON, reasonIn } from "@/lib/reasons";
import type { TicketStatus } from "@/server/tickets";
import { LoyaltyBox } from "./loyalty-box";
import { initialPushState, registerSubscription, type PushState } from "./push-state";
import { RatingForm } from "./rating-form";

/** What changes while the customer waits, polled from the server. */
export type LiveState = {
  status: TicketStatus;
  coming: boolean;
  arrived: boolean;
  paid: boolean;
  expectedAt: number | null;
  cancelReason: string | null;
  canRate: boolean;
  rated: boolean;
  googleReviewUrl: string | null;
};

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

function detectPush(token: string, vapidPublicKey: string | null, ticketOpen: boolean): Promise<PushState> {
  const supported = "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined" && !!vapidPublicKey;
  return initialPushState({
    supported,
    needsHomeScreen: isIos() && !isStandalone(),
    permission: supported ? Notification.permission : "default",
    ticketOpen,
    existingSubscription: async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const existing = await registration?.pushManager.getSubscription();
      return existing?.toJSON() ?? null;
    },
    register: (subscription) => registerSubscription(token, subscription),
  });
}

/** Sent, preparing, ready, collected: where the order is now. */
function Steps({ status, online, t }: { status: TicketStatus; online: boolean; t: CustomerText }) {
  const steps = [...(online ? [t.steps.placed] : []), t.steps.waiting, t.steps.ready, t.steps.done];
  const reached = { placed: 0, waiting: 1, ready: 2, seen: 2, handed_over: 3, cancelled: -1 }[status] - (online ? 0 : 1);
  if (status === "cancelled") return null;
  return (
    <ol className="flex w-full max-w-sm items-start">
      {steps.map((name, i) => {
        const done = i < reached || status === "handed_over";
        const now = i === reached && !done;
        return (
          <li key={name} aria-current={now ? "step" : undefined} className="relative flex flex-1 flex-col items-center gap-1.5 text-xs">
            {i > 0 && <span aria-hidden="true" className={`absolute end-1/2 top-3 h-0.5 w-full ${i <= reached ? "bg-brand" : "bg-zinc-200"}`} />}
            <span
              aria-hidden="true"
              className={`relative z-1 flex h-6 w-6 items-center justify-center rounded-full ${done ? "bg-brand text-white" : now ? "border-2 border-brand bg-white" : "border-2 border-zinc-300 bg-white"}`}
            >
              {done ? <CheckIcon size={14} /> : now ? <span className="h-2 w-2 rounded-full bg-brand motion-safe:animate-pulse" /> : null}
            </span>
            <span className={now || done ? "font-semibold text-zinc-900" : "text-zinc-600"}>{name}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function TicketLive({
  token,
  lang,
  number,
  online,
  orderType,
  initial,
  vapidPublicKey,
  loyalty,
}: {
  token: string;
  lang: Lang;
  number: string;
  online: boolean;
  orderType: OrderType;
  initial: LiveState;
  vapidPublicKey: string | null;
  /** The shop's loyalty programme, when it has an active one for this order. */
  loyalty: { slug: string; program: { kind: "stamps" | "points"; stampsRequired: number; reward: string } } | null;
}) {
  const t = CUSTOMER_TEXT[lang];
  const [live, setLive] = useState<LiveState>(initial);
  const { status } = live;
  const [push, setPush] = useState<PushState>("unknown");
  const [cancelling, setCancelling] = useState<"no" | "asking" | "sending" | "too_late">("no");
  const reportedSeen = useRef(false);
  const ready = status === "ready" || status === "seen";
  const preparing = status === "placed" || status === "waiting";

  // Poll the status until the order is closed.
  useEffect(() => {
    if (status === "handed_over" || status === "cancelled") return;
    let stopped = false;
    const tick = async () => {
      try {
        const response = await fetch(`/api/t/${token}`, { cache: "no-store" });
        if (response.ok) {
          const body = (await response.json()) as LiveState;
          if (!stopped) setLive(body);
        }
      } catch {
        // Offline for a moment: try again on the next tick.
      }
    };
    const timer = setInterval(tick, ready ? 8000 : 4000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [status, ready, token]);

  // When ready: ring, vibrate, and tell the server the customer has seen it (stops re-rings).
  useEffect(() => {
    if (status !== "ready") return;
    chime(4);
    navigator.vibrate?.([400, 200, 400, 200, 800]);
    const report = () => {
      if (reportedSeen.current || document.visibilityState !== "visible") return;
      reportedSeen.current = true;
      void fetch(`/api/t/${token}/seen`, { method: "POST" });
    };
    report();
    document.addEventListener("visibilitychange", report);
    return () => document.removeEventListener("visibilitychange", report);
  }, [status, token]);

  // Push support can only be detected in the browser, so it is read after mount.
  // A subscription left from an earlier order is registered for this one too.
  const openAtFirst = initial.status === "waiting" || initial.status === "placed";
  useEffect(() => {
    let cancelled = false;
    void detectPush(token, vapidPublicKey, openAtFirst).then((next) => {
      if (!cancelled) setPush(next);
    });
    return () => {
      cancelled = true;
    };
  }, [openAtFirst, token, vapidPublicKey]);

  /** Tells the shop something about the customer; the flag goes back when the server did not take it. */
  const tell = useCallback(
    async (what: "coming" | "arrived") => {
      setLive((l) => ({ ...l, [what]: true }));
      try {
        const response = await fetch(`/api/t/${token}/${what}`, { method: "POST" });
        const body = response.ok ? ((await response.json()) as Partial<LiveState>) : {};
        setLive((l) => ({ ...l, [what]: body[what] === true }));
      } catch {
        setLive((l) => ({ ...l, [what]: false }));
      }
    },
    [token],
  );

  const cancel = useCallback(async () => {
    setCancelling("sending");
    try {
      const response = await fetch(`/api/t/${token}/cancel`, { method: "POST" });
      if (response.ok) setLive((l) => ({ ...l, status: "cancelled" }));
      setCancelling(response.ok ? "no" : "too_late");
    } catch {
      setCancelling("asking");
    }
  }, [token]);

  const enablePush = useCallback(async () => {
    unlockSound();
    if (!vapidPublicKey) return;
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPush("denied");
        return;
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(vapidPublicKey),
      });
      setPush((await registerSubscription(token, subscription.toJSON())) ? "on" : "error");
    } catch {
      setPush("error");
    }
  }, [token, vapidPublicKey]);

  const label = ready ? t.status.ready[orderType] : t.status[status as Exclude<TicketStatus, "ready" | "seen">];
  const time = live.expectedAt && new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit", hour12: true }).format(live.expectedAt);

  return (
    <>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-8 text-center" onClick={unlockSound}>
        <div className="flex flex-col items-center gap-1">
          <p className="text-sm text-zinc-600">{t.yourOrder}</p>
          <p className={`text-7xl font-black tracking-wide ${ready ? "text-brand" : "text-zinc-900"}`} dir="ltr">
            {number}
          </p>
        </div>
        <p role="status" className={`rounded-2xl px-6 py-4 text-xl font-bold text-balance ${ready ? "bg-brand text-white motion-safe:animate-pulse" : "bg-white text-zinc-900 ring-1 ring-zinc-200"}`}>
          {label}
        </p>
        <Steps status={status} online={online} t={t} />
        {status === "waiting" && time && <p className="text-zinc-700">{t.expected(time)}</p>}
        {status === "cancelled" && live.cancelReason && <p className="max-w-sm text-zinc-700">{live.cancelReason === UNANSWERED_REASON ? reasonIn(lang, live.cancelReason) : t.shopSaid(reasonIn(lang, live.cancelReason))}</p>}
        {online && !["cancelled", "handed_over"].includes(status) && <p className="text-sm font-medium text-zinc-700">{live.paid ? t.paid : t.unpaid}</p>}

        {orderType === "car" && (status === "waiting" || ready) && (
          <>
            {live.arrived ? (
              <p className="text-sm font-medium text-emerald-700">{t.arrivedDone}</p>
            ) : (
              <button onClick={() => tell("arrived")} className={`${ready ? "btn-primary" : "btn-secondary"} inline-flex min-h-12 items-center gap-2`}>
                <CarIcon />
                {t.arrived}
              </button>
            )}
          </>
        )}
        {ready &&
          orderType === "pickup" &&
          (live.coming ? (
            <p className="text-sm font-medium text-emerald-700">{t.comingDone}</p>
          ) : (
            <button onClick={() => tell("coming")} className="btn-primary min-h-12">
              {t.coming}
            </button>
          ))}

        {status === "handed_over" && <RatingForm key={String(live.canRate)} token={token} state={live} t={t} />}

        {preparing && (
          <div className="flex max-w-sm flex-col items-center gap-3">
            {push === "off" && (
              <>
                <button onClick={enablePush} className="btn-primary min-h-12">
                  {t.notifyMe}
                </button>
                <p className="text-xs text-zinc-600">{t.notifyPrivacy}</p>
              </>
            )}
            {push === "on" && <p className="text-sm font-medium text-emerald-700">{t.notifyOn}</p>}
            {push === "denied" && <p className="text-sm text-zinc-700">{t.notifyDenied}</p>}
            {push === "needs-home-screen" && <p className="text-sm text-zinc-700">{t.notifyIphone}</p>}
            {(push === "unsupported" || push === "error") && <p className="text-sm text-zinc-700">{t.notifyKeepOpen}</p>}
          </div>
        )}

        {status === "placed" &&
          (cancelling === "asking" || cancelling === "sending" ? (
            <div role="group" aria-label={t.cancelQuestion} className="flex flex-wrap items-center justify-center gap-2">
              <p className="font-medium">{t.cancelQuestion}</p>
              <button disabled={cancelling === "sending"} onClick={cancel} className="btn-danger min-h-11">
                {t.cancelYes}
              </button>
              <button autoFocus onClick={() => setCancelling("no")} className="btn-secondary min-h-11 py-2 text-sm">
                {t.back}
              </button>
            </div>
          ) : (
            <button onClick={() => setCancelling("asking")} className="btn-link min-h-11 text-red-700">
              {t.cancelOrder}
            </button>
          ))}
        {cancelling === "too_late" && (
          <p role="alert" className="max-w-sm text-sm text-red-700">
            {t.cancelTooLate}
          </p>
        )}
      </div>
      {loyalty && status !== "cancelled" && (
        <div className="px-4 pb-4">
          <LoyaltyBox token={token} slug={loyalty.slug} program={loyalty.program} collected={status === "handed_over"} t={t} />
        </div>
      )}
    </>
  );
}
