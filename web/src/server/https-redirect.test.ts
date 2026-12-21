import { describe, expect, it } from "vitest";
import { httpsRedirect } from "./https-redirect";

describe("httpsRedirect", () => {
  it("sends plain HTTP to the same URL over HTTPS with a 308", () => {
    const response = httpsRedirect(new Request("http://app.example.com/login?next=%2Fdashboard"));
    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe("https://app.example.com/login?next=%2Fdashboard");
  });

  it("leaves HTTPS requests to the app", () => {
    expect(httpsRedirect(new Request("https://app.example.com/"))).toBeNull();
  });

  it("leaves local previews over plain HTTP alone", () => {
    expect(httpsRedirect(new Request("http://localhost:8787/"))).toBeNull();
    expect(httpsRedirect(new Request("http://127.0.0.1:8787/"))).toBeNull();
  });
});
