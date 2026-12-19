import webpush from "web-push";
import type { PushMessage, PushTarget, Pusher } from "./worker";

/** Web Push through the standard protocol (VAPID), using the web-push library. */
export class WebPusher implements Pusher {
  private readonly vapid: { subject: string; publicKey: string; privateKey: string };

  constructor(env: NodeJS.ProcessEnv = process.env) {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
      throw new Error("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set");
    }
    this.vapid = { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  }

  async send(target: PushTarget, message: PushMessage, topic: string): Promise<"sent" | "gone"> {
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(message),
        {
          vapidDetails: this.vapid,
          // A ready order is only worth delivering for a short while.
          TTL: 15 * 60,
          urgency: "high",
          topic,
          timeout: 10_000,
        },
      );
      return "sent";
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return "gone";
      throw new Error(`push service error${status ? ` (HTTP ${status})` : ""}`);
    }
  }
}
