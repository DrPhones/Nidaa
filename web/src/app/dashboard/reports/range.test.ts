import { describe, expect, it } from "vitest";
import { readRange } from "./range";

describe("the period of a report", () => {
  it("reads two dates or a known number of days", () => {
    expect(readRange({ from: "2026-12-01", to: "2026-12-31" })).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(readRange({ days: "7" })).toEqual({ days: 7 });
  });
  it("falls back to 30 days for anything else", () => {
    for (const bad of [{}, { days: "5" }, { from: "2026-12-31", to: "2026-12-01" }, { from: "2026-13-01", to: "2026-13-02" }, { from: "2020-01-01", to: "2026-01-01" }, { from: "'; drop", to: "x" }]) {
      expect(readRange(bad)).toEqual({ days: 30 });
    }
  });
});
