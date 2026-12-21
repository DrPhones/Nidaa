import { describe, expect, it } from "vitest";
import { CURRENCY, formatAmount, formatPrice } from "./price";

describe("formatAmount", () => {
  it("always shows two decimals", () => {
    expect(formatAmount("17.50")).toBe("17.50");
    expect(formatAmount("18.00")).toBe("18.00");
    expect(formatAmount("18")).toBe("18.00");
    expect(formatAmount("22.5")).toBe("22.50");
    expect(formatAmount("0.05")).toBe("0.05");
    expect(formatAmount("0")).toBe("0.00");
  });

  it("formats from the string, without float error", () => {
    // parseFloat-based formatting gets these wrong: (1.005).toFixed(2) === "1.00".
    expect(formatAmount("1.005")).toBe("1.01");
    expect(formatAmount("1.004")).toBe("1.00");
    expect(formatAmount("99999999.99")).toBe("99999999.99");
    expect(formatAmount("12345678901234567.89")).toBe("12345678901234567.89");
    expect(formatAmount("0.995")).toBe("1.00");
  });

  it("drops leading zeros and surrounding spaces", () => {
    expect(formatAmount(" 007.5 ")).toBe("7.50");
  });

  it("keeps the sign of a negative amount, never shows -0.00", () => {
    expect(formatAmount("-3.00")).toBe("-3.00");
    expect(formatAmount("-1.005")).toBe("-1.01");
    expect(formatAmount("-0.00")).toBe("0.00");
  });

  it("refuses anything that is not a NUMERIC amount", () => {
    for (const bad of ["", "abc", "1,50", "١٧٫٥٠", "1e3", "NaN", ".5", "5.", "+5"]) {
      expect(() => formatAmount(bad)).toThrow(TypeError);
    }
  });
});

describe("formatPrice", () => {
  it("adds the riyal sign after the amount, with Western digits", () => {
    expect(CURRENCY).toBe("ر.س");
    expect(formatPrice("17.50")).toBe("17.50 ر.س");
    expect(formatPrice("18.00")).toBe("18.00 ر.س");
    expect(formatPrice("3")).toBe("3.00 ر.س");
  });
});
