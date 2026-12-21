"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chime, unlockSound } from "@/components/chime";
import { LoyaltyBox } from "./loyalty-box";
import { initialPushState, registerSubscription, type PushState } from "./push-state";
import { RatingForm, type RatingState } from "./rating-form";

type Status = "waiting" | "ready" | "seen" | "handed_over" | "cancelled";

const LABEL: Record<Status, string> = {
  waiting: "قيد التحضير",
  ready: "طلبك جاهز! تفضّل بالاستلام",
  seen: "طلبك جاهز! تفضّل بالاستلام",
  handed_over: "تم الاستلام. بالعافية!",
  cancelled: "أُلغي الطلب",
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
  const supported =
    "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined" && !!vapidPublicKey;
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

export function TicketLive({
  token,
  number,
  initialStatus,
  initialComing,
  initialRating,
  vapidPublicKey,
  loyalty,
}: {
  token: string;
  number: string;
  initialStatus: Status;
  initialComing: boolean;
  initialRating: RatingState;
  vapidPublicKey: string | null;
  /** The shop's stamp program, when it has an active one for this order. */
  loyalty: { slug: string; program: { stampsRequired: number; reward: string } } | null;
}) {
  const [status, setStatus] = useState<Status>(initialStatus);
  const [coming, setComing] = useState(initialComing);
  const [rating, setRating] = useState<RatingState>(initialRating);
  const [push, setPush] = useState<PushState>("unknown");
  const reportedSeen = useRef(false);
  const ready = status === "ready" || status === "seen";

  // Poll the status until the order is closed.
  useEffect(() => {
    if (status === "handed_over" || status === "cancelled") return;
    let stopped = false;
    const tick = async () => {
      try {
        const response = await fetch(`/api/t/${token}`, { cache: "no-store" });
        if (response.ok) {
          const body = (await response.json()) as { status: Status; coming: boolean } & RatingState;
          if (!stopped) {
            setStatus(body.status);
            setComing(body.coming);
            setRating({ canRate: body.canRate, rated: body.rated, googleReviewUrl: body.googleReviewUrl });
          }
        }
      } catch {
        // Offline for a moment: try again on the next tick.
      }
    };
    const timer = setInterval(tick, status === "waiting" ? 4000 : 8000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [status, token]);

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
  useEffect(() => {
    let cancelled = false;
    void detectPush(token, vapidPublicKey, initialStatus === "waiting").then((next) => {
      if (!cancelled) setPush(next);
    });
    return () => {
      cancelled = true;
    };
  }, [initialStatus, token, vapidPublicKey]);

  const sayComing = useCallback(async () => {
    setComing(true);
    try {
      const response = await fetch(`/api/t/${token}/coming`, { method: "POST" });
      const body = response.ok ? ((await response.json()) as { coming: boolean }) : { coming: false };
      setComing(body.coming);
    } catch {
      setComing(false);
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

  return (
    <>
      <div className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center" onClick={unlockSound}>
        <p className="text-sm text-zinc-500">رقم طلبك</p>
        <p
          className={`text-7xl font-black tracking-wider ${ready ? "text-brand" : "text-zinc-900"}`}
          dir="ltr"
          aria-live="polite"
        >
          {number}
        </p>
        <p
          role="status"
          className={`rounded-2xl px-6 py-4 text-xl font-bold ${ready ? "bg-brand text-white motion-safe:animate-pulse" : "bg-zinc-100 text-zinc-800"}`}
        >
          {LABEL[status]}
        </p>

        {ready &&
          (coming ? (
            <p className="text-sm text-emerald-700">أبلغنا الموظفين أنك في الطريق.</p>
          ) : (
            <button onClick={sayComing} className="btn-primary">
              أنا جاي
            </button>
          ))}

        {status === "handed_over" && <RatingForm key={String(rating.canRate)} token={token} state={rating} />}

        {status === "waiting" && (
          <div className="flex max-w-sm flex-col items-center gap-3">
            {push === "off" && (
              <>
                <button onClick={enablePush} className="btn-primary">
                  نبّهني لما يجهز طلبي
                </button>
                <p className="text-xs text-zinc-500">
                  للتنبيه بهذا الطلب فقط، ونحذفه بعد الاستلام.{" "}
                  <a href="/privacy" className="underline">
                    الخصوصية
                  </a>
                </p>
              </>
            )}
            {push === "on" && <p className="text-sm text-emerald-700">التنبيهات مفعّلة. نرسل لك إشعاراً لما يجهز طلبك.</p>}
            {push === "denied" && (
              <p className="text-sm text-zinc-600">التنبيهات مرفوضة في المتصفح. أبقِ هذه الصفحة مفتوحة وسنرن لما يجهز.</p>
            )}
            {push === "needs-home-screen" && (
              <p className="text-sm text-zinc-600">
                على iPhone: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية» وافتح الطلب منها لتصلك التنبيهات. أو أبقِ
                هذه الصفحة مفتوحة.
              </p>
            )}
            {(push === "unsupported" || push === "error") && (
              <p className="text-sm text-zinc-600">أبقِ هذه الصفحة مفتوحة وسنرن لما يجهز طلبك.</p>
            )}
          </div>
        )}
      </div>
      {loyalty && status !== "cancelled" && (
        <div className="flex justify-center px-6 pb-4">
          <LoyaltyBox token={token} slug={loyalty.slug} program={loyalty.program} collected={status === "handed_over"} />
        </div>
      )}
    </>
  );
}
