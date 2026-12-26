import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { default: robots } = await import("./robots");
const { default: sitemap } = await import("./sitemap");

describe("robots and sitemap", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("keep staff pages and secret links out of search engines", () => {
    vi.stubEnv("APP_URL", "https://app.example.com/");
    const rules = robots().rules;
    const disallow = (Array.isArray(rules) ? rules[0] : rules).disallow;
    for (const path of ["/dashboard", "/onboarding", "/account", "/platform", "/api/", "/t/", "/s/", "/c/"]) {
      expect(disallow).toContain(path);
    }
    expect(robots().sitemap).toBe("https://app.example.com/sitemap.xml");
  });

  it("list only public pages, on the configured address", () => {
    vi.stubEnv("APP_URL", "https://app.example.com");
    expect(sitemap().map((e) => e.url)).toEqual(["", "en", "demo", "pricing", "terms", "privacy"].map((p) => `https://app.example.com/${p}`));
  });
});
