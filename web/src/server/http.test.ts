import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { appUrl, clientIpFrom, isCrossSite, readJson } = await import("./http");

function chunkedRequest(parts: string[]): Request {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
  // No Content-Length: the body arrives as a stream, like a chunked upload.
  return new Request("http://app.test/x", { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("readJson", () => {
  it("parses a small JSON body", async () => {
    const request = new Request("http://app.test/x", { method: "POST", body: '{"a":1}' });
    expect(await readJson(request)).toEqual({ a: 1 });
  });

  it("refuses a declared Content-Length over the cap", async () => {
    const request = new Request("http://app.test/x", {
      method: "POST",
      body: "{}",
      headers: { "content-length": "999999" },
    });
    expect(await readJson(request, 100)).toBeUndefined();
  });

  it("stops reading a streamed body once it passes the cap", async () => {
    const request = chunkedRequest(['{"a":"', "x".repeat(80), "x".repeat(80), '"}']);
    expect(await readJson(request, 100)).toBeUndefined();
  });

  it("accepts a streamed body under the cap, including multibyte text", async () => {
    const request = chunkedRequest(['{"name":"', "سارة", '"}']);
    expect(await readJson(request, 100)).toEqual({ name: "سارة" });
  });

  it("returns undefined for invalid or empty JSON", async () => {
    expect(await readJson(new Request("http://app.test/x", { method: "POST", body: "{nope" }))).toBeUndefined();
    expect(await readJson(new Request("http://app.test/x", { method: "POST" }))).toBeUndefined();
  });
});

describe("isCrossSite", () => {
  const withHeaders = (headers: Record<string, string>) => new Request("http://app.test/x", { method: "POST", headers });

  it("allows a request without Origin", () => {
    expect(isCrossSite(withHeaders({ host: "app.test" }))).toBe(false);
  });

  it("allows the same host", () => {
    expect(isCrossSite(withHeaders({ host: "app.test", origin: "https://app.test" }))).toBe(false);
  });

  it("refuses another host and a malformed Origin", () => {
    expect(isCrossSite(withHeaders({ host: "app.test", origin: "https://evil.test" }))).toBe(true);
    expect(isCrossSite(withHeaders({ host: "app.test", origin: "null" }))).toBe(true);
  });
});

describe("appUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses APP_URL without a trailing slash", () => {
    vi.stubEnv("APP_URL", "https://nidaa.example/");
    expect(appUrl()).toBe("https://nidaa.example");
  });

  it("requires APP_URL in production", () => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => appUrl()).toThrow(/APP_URL/);
  });
});

describe("clientIpFrom", () => {
  const headers = (h: Record<string, string>) => (name: string) => h[name] ?? null;
  const spoofed = { "x-forwarded-for": "6.6.6.6, 10.0.0.1", "x-real-ip": "203.0.113.9" };

  it("trusts no header without TRUST_PROXY", () => {
    expect(clientIpFrom(headers(spoofed), {})).toBeNull();
  });

  it("behind Caddy reads X-Forwarded-For (Caddy overwrites it)", () => {
    expect(clientIpFrom(headers(spoofed), { TRUST_PROXY: "1" })).toBe("6.6.6.6");
  });

  it("behind Railway reads only X-Real-IP, never a client-sent X-Forwarded-For", () => {
    const env = { TRUST_PROXY: "1", CLIENT_IP_HEADER: "x-real-ip" };
    expect(clientIpFrom(headers(spoofed), env)).toBe("203.0.113.9");
    expect(clientIpFrom(headers({ "x-forwarded-for": "6.6.6.6" }), env)).toBeNull();
  });

  it("on Cloudflare reads only CF-Connecting-IP", () => {
    const env = { TRUST_PROXY: "1", CLIENT_IP_HEADER: "cf-connecting-ip" };
    expect(clientIpFrom(headers({ ...spoofed, "cf-connecting-ip": "198.51.100.7" }), env)).toBe("198.51.100.7");
    expect(clientIpFrom(headers(spoofed), env)).toBeNull();
  });

  it("falls back to X-Forwarded-For for an unknown header name, never reading an arbitrary header", () => {
    const env = { TRUST_PROXY: "1", CLIENT_IP_HEADER: "x-evil" };
    expect(clientIpFrom(headers({ ...spoofed, "x-evil": "1.2.3.4" }), env)).toBe("6.6.6.6");
  });
});
