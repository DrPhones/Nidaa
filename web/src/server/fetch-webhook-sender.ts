import type { WebhookSender } from "./worker";
import { checkWebhookUrl } from "./webhooks";

const TIMEOUT_MS = 10_000;

/**
 * POSTs a webhook with `fetch`, for Cloudflare Workers where `node:https` and a
 * custom DNS lookup are not available. The URL is checked as on Node (https,
 * port 443, no credentials, no local names or blocked address literals), the
 * request times out and never follows a redirect (a 3xx is a failed attempt).
 *
 * Unlike HttpsWebhookSender, it cannot re-check the resolved address at
 * connect time (DNS rebinding). A Worker's outbound requests leave from
 * Cloudflare's network, which has no route into our private network, so the
 * address check there is defence in depth rather than the only guard.
 */
export class FetchWebhookSender implements WebhookSender {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async post(url: string, body: string, headers: Record<string, string>): Promise<{ status: number }> {
    const checked = checkWebhookUrl(url);
    if (!checked.ok) throw new Error(`refused webhook URL: ${checked.message}`);
    const response = await this.fetchImpl(checked.url.href, {
      method: "POST",
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Only the status matters; do not read an arbitrarily large body.
    await response.body?.cancel();
    return { status: response.status };
  }
}
