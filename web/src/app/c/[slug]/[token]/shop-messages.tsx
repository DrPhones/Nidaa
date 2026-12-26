"use client";

import { useEffect, useState } from "react";
import { CUSTOMER_TEXT } from "@/lib/customer-text";
import type { Lang } from "@/lib/i18n";

type State = "unknown" | "unsupported" | "off" | "on" | "denied" | "failed";

/** Whether this card gets the shop's messages here is remembered per card: the browser's one subscription also serves order alerts. */
const flag = (token: string) => `card-messages:${token}`;

function keyBytes(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob((value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** The customer asks for the shop's offers, or stops them. Off until they press. */
export function ShopMessages({ slug, token, shop, vapidPublicKey, lang }: { slug: string; token: string; shop: string; vapidPublicKey: string | null; lang: Lang }) {
  const t = CUSTOMER_TEXT[lang];
  const [state, setState] = useState<State>("unknown");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    const supported = "serviceWorker" in navigator && "PushManager" in window && typeof Notification !== "undefined" && !!vapidPublicKey;
    const next: State = !supported ? "unsupported" : Notification.permission === "denied" ? "denied" : Notification.permission === "granted" && localStorage.getItem(flag(token)) === "1" ? "on" : "off";
    void Promise.resolve().then(() => setState(next));
  }, [token, vapidPublicKey]);

  const send = (method: "POST" | "DELETE", body: unknown) =>
    fetch(`/api/c/${slug}/${token}/messages`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  async function turnOn() {
    if (!vapidPublicKey) return;
    setWorking(true);
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      if ((await Notification.requestPermission()) !== "granted") {
        setState("denied");
        return;
      }
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) });
      if (!(await send("POST", subscription.toJSON())).ok) throw new Error("not registered");
      localStorage.setItem(flag(token), "1");
      setState("on");
    } catch {
      setState("failed");
    } finally {
      setWorking(false);
    }
  }

  async function turnOff() {
    setWorking(true);
    try {
      const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (subscription && !(await send("DELETE", { endpoint: subscription.endpoint })).ok) throw new Error("not removed");
      localStorage.removeItem(flag(token));
      setState("off");
    } catch {
      setState("failed");
    } finally {
      setWorking(false);
    }
  }

  if (state === "unknown" || state === "unsupported") return null;
  return (
    <section className="flex w-full flex-col items-center gap-2 rounded-2xl border border-zinc-200 bg-white p-4">
      <h2 className="font-semibold">{t.messagesOffer(shop)}</h2>
      <p className="text-sm text-zinc-600">{state === "on" ? t.messagesActive : state === "denied" ? t.messagesDenied : t.messagesHint}</p>
      {state !== "denied" && (
        <button type="button" disabled={working} onClick={state === "on" ? turnOff : turnOn} className="btn-secondary min-h-11">
          {state === "on" ? t.messagesOff : t.messagesOn}
        </button>
      )}
      {state === "failed" && (
        <p role="alert" className="text-sm text-red-700">
          {t.networkError}
        </p>
      )}
    </section>
  );
}
