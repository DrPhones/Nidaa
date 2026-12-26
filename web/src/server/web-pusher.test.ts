import { createECDH, createPublicKey, randomBytes, verify } from "node:crypto";
import ece from "http_ece";
import { generateVAPIDKeys } from "web-push";
import { describe, expect, it } from "vitest";
import { base64UrlDecode, encryptPayload, isPushServiceEndpoint, vapidAuthorization, WebPusher } from "./web-pusher";

// Interop checks against independent implementations: http_ece (the decryptor
// web-push itself is built on) for RFC 8291, and Node's crypto for VAPID ES256.

function receiver() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    target: {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: auth.toString("base64url"),
    },
  };
}

function decrypt(body: Uint8Array, r: ReturnType<typeof receiver>): string {
  return ece
    .decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: r.ecdh, authSecret: r.target.auth })
    .toString("utf8");
}

function vapidEnv() {
  const keys = generateVAPIDKeys();
  return { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: "mailto:ops@example.com" };
}

function verifyJwt(authorization: string, publicKeyB64: string) {
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(authorization);
  if (!match) throw new Error(`bad authorization header: ${authorization}`);
  const [, header, claims, signature, k] = match;
  const point = base64UrlDecode(publicKeyB64);
  const key = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: Buffer.from(point.slice(1, 33)).toString("base64url"),
      y: Buffer.from(point.slice(33, 65)).toString("base64url"),
    },
    format: "jwk",
  });
  const ok = verify(
    "sha256",
    Buffer.from(`${header}.${claims}`),
    { key, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url"),
  );
  return {
    ok,
    k,
    header: JSON.parse(Buffer.from(header, "base64url").toString("utf8")),
    claims: JSON.parse(Buffer.from(claims, "base64url").toString("utf8")),
  };
}

describe("encryptPayload (RFC 8291)", () => {
  it("produces a message the receiver can decrypt", async () => {
    const r = receiver();
    const text = JSON.stringify({ title: "طلبك جاهز: 42", body: "تفضّل باستلام طلبك.", url: "/t/x", tag: "t" });
    const body = await encryptPayload(r.target, new TextEncoder().encode(text));
    expect(decrypt(body, r)).toBe(text);
    // Header: 16-byte salt, record size 4096, key id = 65-byte sender key.
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
  });

  it("uses a fresh salt and sender key for every message", async () => {
    const r = receiver();
    const payload = new TextEncoder().encode("same");
    const a = await encryptPayload(r.target, payload);
    const b = await encryptPayload(r.target, payload);
    expect(Buffer.from(a.slice(0, 16)).equals(Buffer.from(b.slice(0, 16)))).toBe(false);
    expect(Buffer.from(a.slice(21, 86)).equals(Buffer.from(b.slice(21, 86)))).toBe(false);
  });

  it("cannot be decrypted with another subscription's auth secret", async () => {
    const r = receiver();
    const body = await encryptPayload(r.target, new TextEncoder().encode("secret"));
    const other = { ...r, target: { ...r.target, auth: randomBytes(16).toString("base64url") } };
    expect(() => decrypt(body, other)).toThrow();
  });

  it("rejects malformed keys and oversized payloads", async () => {
    const r = receiver();
    await expect(encryptPayload({ ...r.target, auth: "AAAA" }, new Uint8Array(1))).rejects.toThrow(/16 bytes/);
    await expect(encryptPayload({ ...r.target, p256dh: "AAAA" }, new Uint8Array(1))).rejects.toThrow(/P-256/);
    await expect(encryptPayload(r.target, new Uint8Array(5000))).rejects.toThrow(/too large/);
  });
});

describe("vapidAuthorization (RFC 8292)", () => {
  it("signs an ES256 JWT that verifies with the public key", async () => {
    const env = vapidEnv();
    const keys = { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
    const header = await vapidAuthorization(keys, "https://fcm.googleapis.com", 1_000_000);
    const jwt = verifyJwt(header, env.VAPID_PUBLIC_KEY);
    expect(jwt.ok).toBe(true);
    expect(jwt.k).toBe(env.VAPID_PUBLIC_KEY);
    expect(jwt.header).toEqual({ typ: "JWT", alg: "ES256" });
    expect(jwt.claims).toEqual({ aud: "https://fcm.googleapis.com", exp: 1_000_000 + 12 * 3600, sub: "mailto:ops@example.com" });
  });

  it("fails verification against a different key", async () => {
    const env = vapidEnv();
    const keys = { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
    const header = await vapidAuthorization(keys, "https://fcm.googleapis.com", 1_000_000);
    expect(verifyJwt(header, vapidEnv().VAPID_PUBLIC_KEY).ok).toBe(false);
  });
});

describe("isPushServiceEndpoint", () => {
  it.each([
    ["https://fcm.googleapis.com/fcm/send/x", true],
    ["https://updates.push.services.mozilla.com/wpush/v2/x", true],
    ["https://wns2-db5p.notify.windows.com/w/?token=x", true],
    ["https://web.push.apple.com/QAbc", true],
    ["http://fcm.googleapis.com/fcm/send/x", false],
    ["https://fcm.googleapis.com:8443/x", false],
    ["https://user:pw@fcm.googleapis.com/x", false],
    ["https://fcm.googleapis.com.evil.example/x", false],
    ["https://evilpush.apple.com/x", false],
    ["https://169.254.169.254/latest/meta-data", false],
    ["https://localhost/x", false],
    ["not a url", false],
  ])("%s -> %s", (endpoint, expected) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(expected);
  });
});

describe("WebPusher.send", () => {
  const message = { title: "طلبك جاهز: 7", body: "x", url: "/t/abc", tag: "ticket-1" };

  function fakeFetch(status: number) {
    const calls: { url: string; init: RequestInit }[] = [];
    const impl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(null, { status });
    }) as typeof fetch;
    return { calls, impl };
  }

  it("posts an encrypted, VAPID-signed message with the delivery headers", async () => {
    const env = vapidEnv();
    const r = receiver();
    const f = fakeFetch(201);
    const pusher = new WebPusher(env, f.impl, () => 2_000_000);
    expect(await pusher.send(r.target, message, "a".repeat(32))).toBe("sent");

    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0];
    expect(url).toBe(r.target.endpoint);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.TTL).toBe("900");
    expect(headers.Urgency).toBe("high");
    expect(headers.Topic).toBe("a".repeat(32));
    const jwt = verifyJwt(headers.Authorization, env.VAPID_PUBLIC_KEY);
    expect(jwt.ok).toBe(true);
    expect(jwt.claims.aud).toBe("https://fcm.googleapis.com");
    expect(JSON.parse(decrypt(init.body as Uint8Array, r))).toEqual(message);
  });

  it("reports a removed subscription as gone and other failures as errors", async () => {
    const r = receiver();
    expect(await new WebPusher(vapidEnv(), fakeFetch(410).impl).send(r.target, message, "t")).toBe("gone");
    expect(await new WebPusher(vapidEnv(), fakeFetch(404).impl).send(r.target, message, "t")).toBe("gone");
    await expect(new WebPusher(vapidEnv(), fakeFetch(500).impl).send(r.target, message, "t")).rejects.toThrow(/HTTP 500/);
    await expect(new WebPusher(vapidEnv(), fakeFetch(301).impl).send(r.target, message, "t")).rejects.toThrow(/HTTP 301/);
  });

  it("never contacts an endpoint that is not a browser push service", async () => {
    const r = receiver();
    const f = fakeFetch(201);
    const target = { ...r.target, endpoint: "https://169.254.169.254/latest/meta-data" };
    expect(await new WebPusher(vapidEnv(), f.impl).send(target, message, "t")).toBe("gone");
    expect(f.calls).toHaveLength(0);
  });

  it("refuses to start without VAPID settings", () => {
    expect(() => new WebPusher({})).toThrow(/VAPID/);
    expect(() => new WebPusher({ ...vapidEnv(), VAPID_SUBJECT: "ops@example.com" })).toThrow(/mailto/);
  });
});
