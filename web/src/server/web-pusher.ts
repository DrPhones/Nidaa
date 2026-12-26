import type { PushMessage, PushTarget, Pusher } from "./worker";

// Web Push (RFC 8030) with message encryption (RFC 8291, aes128gcm per RFC 8188)
// and VAPID (RFC 8292), written on Web Crypto so the same code runs in Node and
// in Cloudflare Workers.

/**
 * Push services of the browsers we support. A subscription endpoint comes from
 * the customer's browser, so without this list anyone could make the server
 * POST to an address of their choosing.
 */
const PUSH_SERVICE_HOSTS = ["fcm.googleapis.com", "android.googleapis.com"];
const PUSH_SERVICE_SUFFIXES = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.includes(host) || PUSH_SERVICE_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

const RECORD_SIZE = 4096;
/** One record: payload + 1 delimiter byte + 16 tag bytes must fit in RECORD_SIZE. */
const MAX_PAYLOAD_BYTES = RECORD_SIZE - 17;
const TTL_SECONDS = 15 * 60; // a ready order is only worth delivering for a short while
const JWT_LIFETIME_SECONDS = 12 * 60 * 60; // RFC 8292: at most 24 hours
const encoder = new TextEncoder();

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8);
  return new Uint8Array(bits);
}

/** A P-256 public key in uncompressed form: 0x04 || X || Y. */
function assertUncompressedPoint(key: Uint8Array, what: string): void {
  if (key.length !== 65 || key[0] !== 0x04) throw new Error(`${what} is not an uncompressed P-256 public key`);
}

/**
 * Encrypts `payload` for one subscription (RFC 8291). `salt` and the sender's
 * key pair are fresh for every message unless a test passes its own.
 */
export async function encryptPayload(
  target: Pick<PushTarget, "p256dh" | "auth">,
  payload: Uint8Array<ArrayBuffer>,
  fixed?: { salt: Uint8Array<ArrayBuffer>; senderKeys: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new Error("push payload too large");
  const receiverPublic = base64UrlDecode(target.p256dh);
  assertUncompressedPoint(receiverPublic, "p256dh");
  const authSecret = base64UrlDecode(target.auth);
  if (authSecret.length !== 16) throw new Error("auth secret must be 16 bytes");

  const senderKeys =
    fixed?.senderKeys ??
    ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const senderPublic = new Uint8Array((await crypto.subtle.exportKey("raw", senderKeys.publicKey)) as ArrayBuffer);
  const receiverKey = await crypto.subtle.importKey("raw", receiverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // Standard EcdhKeyDeriveParams; the Workers type package spells `public` differently, hence the cast.
  const ecdhParams = { name: "ECDH", public: receiverKey } as Parameters<SubtleCrypto["deriveBits"]>[0];
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits(ecdhParams, senderKeys.privateKey, 256));

  const keyInfo = concat(encoder.encode("WebPush: info\0"), receiverPublic, senderPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // A single record: the payload followed by the last-record delimiter 0x02.
  const record = concat(payload, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, record));

  const header = new Uint8Array(16 + 4 + 1 + senderPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = senderPublic.length;
  header.set(senderPublic, 21);
  return concat(header, ciphertext);
}

/** The VAPID key pair as web-push generates it: raw base64url public point and private scalar. */
export type VapidKeys = { subject: string; publicKey: string; privateKey: string };

async function importVapidPrivateKey(keys: VapidKeys): Promise<CryptoKey> {
  const publicKey = base64UrlDecode(keys.publicKey);
  assertUncompressedPoint(publicKey, "VAPID_PUBLIC_KEY");
  const d = base64UrlDecode(keys.privateKey);
  if (d.length !== 32) throw new Error("VAPID_PRIVATE_KEY must be 32 bytes");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: base64UrlEncode(publicKey.slice(1, 33)),
      y: base64UrlEncode(publicKey.slice(33, 65)),
      d: base64UrlEncode(d),
      ext: false,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** The `Authorization: vapid t=…, k=…` value for one push service origin (RFC 8292). */
export async function vapidAuthorization(keys: VapidKeys, audience: string, nowSeconds: number): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(
    encoder.encode(JSON.stringify({ aud: audience, exp: nowSeconds + JWT_LIFETIME_SECONDS, sub: keys.subject })),
  );
  const signingInput = `${header}.${claims}`;
  const key = await importVapidPrivateKey(keys);
  // Web Crypto returns the IEEE P1363 form (r || s), which is what JWS ES256 expects.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(signingInput)),
  );
  return `vapid t=${signingInput}.${base64UrlEncode(signature)}, k=${keys.publicKey}`;
}

export function vapidKeysFrom(env: Record<string, string | undefined>): VapidKeys {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    throw new Error("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set");
  }
  if (!/^(mailto:|https:\/\/)/.test(env.VAPID_SUBJECT)) throw new Error("VAPID_SUBJECT must be a mailto: or https: URL");
  return { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
}

/** Sends Web Push messages through the browser's push service. */
export class WebPusher implements Pusher {
  private readonly vapid: VapidKeys;

  constructor(
    env: Record<string, string | undefined> = process.env,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly nowSeconds: () => number = () => Math.floor(Date.now() / 1000),
  ) {
    this.vapid = vapidKeysFrom(env);
  }

  async send(target: PushTarget, message: PushMessage, topic: string): Promise<"sent" | "gone"> {
    if (!isPushServiceEndpoint(target.endpoint)) {
      // Not a browser push service (see PUSH_SERVICE_HOSTS): never contact it.
      return "gone";
    }
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(topic)) throw new Error("push topic must be 1-32 URL-safe characters");
    const body = await encryptPayload(target, encoder.encode(JSON.stringify(message)));
    const audience = new URL(target.endpoint).origin;
    const response = await this.fetchImpl(target.endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: await vapidAuthorization(this.vapid, audience, this.nowSeconds()),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "high",
        // The push service replaces an undelivered message with the same topic.
        Topic: topic,
      },
      body,
    });
    // The body is not needed; release the connection.
    await response.body?.cancel();
    if (response.status >= 200 && response.status < 300) return "sent";
    if (response.status === 404 || response.status === 410) return "gone";
    throw new Error(`push service error (HTTP ${response.status})`);
  }
}
