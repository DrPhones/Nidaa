import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import type { LookupFunction } from "node:net";
import type { WebhookSender } from "./worker";
import { checkWebhookUrl, isBlockedAddress } from "./webhooks";

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 4096;

/**
 * Resolves the host as usual but refuses it if any address is local or
 * private. It runs when the socket connects, so a DNS answer that changes
 * after the URL was checked (DNS rebinding) is still caught.
 */
export const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    const list = addresses as unknown as LookupAddress[];
    if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
      const refused = Object.assign(new Error(`refused to connect to a private address for ${hostname}`), {
        code: "EADDRBLOCKED",
      });
      return callback(refused, "", 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

/** POSTs a webhook over HTTPS with certificate checks, a timeout, no redirects and the address guard. */
export class HttpsWebhookSender implements WebhookSender {
  post(url: string, body: string, headers: Record<string, string>): Promise<{ status: number }> {
    const checked = checkWebhookUrl(url);
    if (!checked.ok) return Promise.reject(new Error(`refused webhook URL: ${checked.message}`));
    return new Promise((resolve, reject) => {
      const req = request(
        checked.url,
        {
          method: "POST",
          headers: { ...headers, "Content-Length": Buffer.byteLength(body).toString() },
          lookup: guardedLookup,
          timeout: TIMEOUT_MS,
          agent: false,
        },
        (res) => {
          let received = 0;
          res.on("data", (chunk: Buffer) => {
            received += chunk.length;
            if (received > MAX_RESPONSE_BYTES) res.destroy();
          });
          res.on("close", () => resolve({ status: res.statusCode ?? 0 }));
          res.on("error", () => resolve({ status: res.statusCode ?? 0 }));
        },
      );
      req.on("timeout", () => req.destroy(new Error("webhook timed out")));
      req.on("error", reject);
      req.end(body);
    });
  }
}
