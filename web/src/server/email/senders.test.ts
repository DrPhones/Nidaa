import { describe, expect, it, vi } from "vitest";
import { ConsoleSender, ResendSender, senderFromEnv } from "./senders";

describe("ResendSender", () => {
  it("posts the code with the idempotency key and bearer token", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "x" }), { status: 200 }));
    await new ResendSender("re_test", "Nidaa <no-reply@example.com>", fetchImpl).send("a@example.com", "123456", "login-code/1");

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_test", "Idempotency-Key": "login-code/1" });
    const body = JSON.parse(String(init.body));
    expect(body.to).toEqual(["a@example.com"]);
    expect(body.text).toContain("123456");
  });

  it("fails loudly on a provider error without echoing the response body", async () => {
    const fetchImpl = vi.fn(async () => new Response("secret details", { status: 422 }));
    const sending = new ResendSender("re_test", "from@example.com", fetchImpl).send("a@example.com", "1", "k");
    await expect(sending).rejects.toThrow("HTTP 422");
    await expect(sending).rejects.not.toThrow("secret details");
  });
});

describe("senderFromEnv", () => {
  it("refuses to start without provider settings", () => {
    expect(() => senderFromEnv({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toThrow("RESEND_API_KEY");
  });

  it("never prints codes in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      await expect(new ConsoleSender().send("a@example.com", "123456")).rejects.toThrow("not allowed in production");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
