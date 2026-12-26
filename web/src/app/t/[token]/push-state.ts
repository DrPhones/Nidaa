/**
 * What the order page says about "order ready" alerts when it opens.
 *
 * The service worker is site-wide, so a browser that subscribed for an earlier
 * order already has a push subscription. The server stores subscriptions per
 * order, though: that old subscription only alerts for this order once it is
 * registered here too. So "on" means "this order's server accepted it".
 */

export type PushState = "unknown" | "unsupported" | "needs-home-screen" | "off" | "on" | "denied" | "error";

export type PushCheck = {
  /** Service worker, Push API and a server key are all there. */
  supported: boolean;
  /** iPhone/iPad outside a home-screen app: push needs "Add to Home Screen" first. */
  needsHomeScreen: boolean;
  permission: NotificationPermission;
  /** Only an order still being prepared can get an "order ready" alert. */
  ticketOpen: boolean;
  /** The push subscription this browser already has, if any. */
  existingSubscription: () => Promise<PushSubscriptionJSON | null>;
  /** Registers a subscription for this order; true when the server answered 2xx. */
  register: (subscription: PushSubscriptionJSON) => Promise<boolean>;
};

export async function initialPushState(check: PushCheck): Promise<PushState> {
  if (!check.supported) return check.needsHomeScreen ? "needs-home-screen" : "unsupported";
  if (check.permission === "denied") return "denied";
  try {
    const existing = await check.existingSubscription();
    // "off" shows the opt-in button, which asks again and registers this order.
    if (!existing || check.permission !== "granted" || !check.ticketOpen) return "off";
    return (await check.register(existing)) ? "on" : "off";
  } catch {
    return "off";
  }
}

/** POSTs a push subscription to this order; the same body the opt-in button sends. */
export async function registerSubscription(token: string, subscription: PushSubscriptionJSON): Promise<boolean> {
  const response = await fetch(`/api/t/${token}/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription),
  });
  return response.ok;
}
