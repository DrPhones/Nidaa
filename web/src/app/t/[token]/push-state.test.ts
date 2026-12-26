import { afterEach, describe, expect, it, vi } from "vitest";
import { initialPushState, registerSubscription, type PushCheck } from "./push-state";

const subscription: PushSubscriptionJSON = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  keys: { p256dh: "p".repeat(40), auth: "a".repeat(16) },
};

function check(overrides: Partial<PushCheck> = {}): PushCheck & { register: ReturnType<typeof vi.fn> } {
  const register = vi.fn(async () => true);
  return {
    supported: true,
    needsHomeScreen: false,
    permission: "granted",
    ticketOpen: true,
    existingSubscription: async () => subscription,
    register,
    ...overrides,
  } as PushCheck & { register: ReturnType<typeof vi.fn> };
}

describe("initialPushState", () => {
  it("registers an existing subscription with this order and says on only after the server accepts it", async () => {
    const c = check();
    expect(await initialPushState(c)).toBe("on");
    expect(c.register).toHaveBeenCalledExactlyOnceWith(subscription);
  });

  it("shows the opt-in button when this order refuses the subscription (closed, too many devices)", async () => {
    const c = check({ register: vi.fn(async () => false) });
    expect(await initialPushState(c)).toBe("off");
  });

  it("shows the opt-in button when registering fails on the network", async () => {
    const c = check({
      register: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    });
    expect(await initialPushState(c)).toBe("off");
  });

  it("does not register for an order that is no longer being prepared", async () => {
    const c = check({ ticketOpen: false });
    expect(await initialPushState(c)).toBe("off");
    expect(c.register).not.toHaveBeenCalled();
  });

  it("does not register a subscription whose permission was reset", async () => {
    const c = check({ permission: "default" });
    expect(await initialPushState(c)).toBe("off");
    expect(c.register).not.toHaveBeenCalled();
  });

  it("is off without a subscription, and never registers one it does not have", async () => {
    const c = check({ existingSubscription: async () => null });
    expect(await initialPushState(c)).toBe("off");
    expect(c.register).not.toHaveBeenCalled();
  });

  it("is off when the browser cannot read its subscription", async () => {
    const c = check({
      existingSubscription: async () => {
        throw new Error("no registration");
      },
    });
    expect(await initialPushState(c)).toBe("off");
  });

  it("reports denied and unsupported browsers without touching the server", async () => {
    const denied = check({ permission: "denied" });
    expect(await initialPushState(denied)).toBe("denied");
    const unsupported = check({ supported: false });
    expect(await initialPushState(unsupported)).toBe("unsupported");
    const iphone = check({ supported: false, needsHomeScreen: true });
    expect(await initialPushState(iphone)).toBe("needs-home-screen");
    for (const c of [denied, unsupported, iphone]) expect(c.register).not.toHaveBeenCalled();
  });
});

describe("registerSubscription", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("POSTs the subscription JSON to this order's subscribe endpoint", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await registerSubscription("tok123", subscription)).toBe(true);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/t/tok123/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription),
    });
  });

  it("is false for a non-2xx answer", async () => {
    for (const status of [404, 409, 429]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status })));
      expect(await registerSubscription("tok123", subscription)).toBe(false);
    }
  });
});
