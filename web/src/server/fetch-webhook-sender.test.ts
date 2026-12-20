import { describe, expect, it } from "vitest";
import { FetchWebhookSender } from "./fetch-webhook-sender";

function fakeFetch(status: number) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(status === 204 ? null : "x".repeat(10_000), { status });
  }) as typeof fetch;
  return { calls, impl };
}

describe("FetchWebhookSender", () => {
  it("posts the body and headers without following redirects", async () => {
    const f = fakeFetch(204);
    const result = await new FetchWebhookSender(f.impl).post("https://pos.example.com/hook", "{}", { "X-Test": "1" });
    expect(result).toEqual({ status: 204 });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].url).toBe("https://pos.example.com/hook");
    expect(f.calls[0].init.method).toBe("POST");
    expect(f.calls[0].init.redirect).toBe("manual");
    expect(f.calls[0].init.body).toBe("{}");
    expect(f.calls[0].init.headers).toEqual({ "X-Test": "1" });
  });

  it("reports a redirect as its status so the delivery is retried, not followed", async () => {
    const f = fakeFetch(302);
    expect(await new FetchWebhookSender(f.impl).post("https://pos.example.com/hook", "{}", {})).toEqual({ status: 302 });
  });

  it.each([
    "http://pos.example.com/hook",
    "https://127.0.0.1/hook",
    "https://169.254.169.254/latest",
    "https://localhost/hook",
    "https://pos.internal/hook",
    "https://pos.example.com:8443/hook",
    "https://user:pw@pos.example.com/hook",
  ])("refuses %s without sending anything", async (url) => {
    const f = fakeFetch(200);
    await expect(new FetchWebhookSender(f.impl).post(url, "{}", {})).rejects.toThrow(/refused webhook URL/);
    expect(f.calls).toHaveLength(0);
  });
});
