import { describe, expect, it } from "vitest";
import { CARDS, ITEMS, STAMPS, arabicCount, arabicNoun, durationParts, formatDuration } from "./arabic-count";

describe("arabicCount", () => {
  it("counts stamps the way Arabic counts them", () => {
    expect(arabicCount(0, STAMPS)).toBe("0 ختم");
    expect(arabicCount(1, STAMPS)).toBe("ختم واحد");
    expect(arabicCount(2, STAMPS)).toBe("ختمان");
    expect(arabicCount(3, STAMPS)).toBe("3 أختام");
    expect(arabicCount(10, STAMPS)).toBe("10 أختام");
    expect(arabicCount(11, STAMPS)).toBe("11 ختماً");
    expect(arabicCount(99, STAMPS)).toBe("99 ختماً");
    expect(arabicCount(100, STAMPS)).toBe("100 ختم");
    expect(arabicCount(103, STAMPS)).toBe("103 أختام");
  });

  it("handles feminine nouns", () => {
    expect(arabicCount(1, CARDS)).toBe("بطاقة واحدة");
    expect(arabicCount(2, CARDS)).toBe("بطاقتان");
    expect(arabicCount(5, CARDS)).toBe("5 بطاقات");
    expect(arabicCount(12, ITEMS)).toBe("12 صنفاً");
  });

  it("gives the noun alone for a separately shown figure", () => {
    expect(arabicNoun(3, STAMPS)).toBe("أختام");
    expect(arabicNoun(1, STAMPS)).toBe("ختم");
  });
});

describe("durations", () => {
  it("shows seconds under a minute and minutes after", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(12)).toBe("12 ثانية");
    expect(formatDuration(5)).toBe("5 ثوانٍ");
    expect(formatDuration(59.4)).toBe("59 ثانية");
    expect(formatDuration(59.6)).toBe("1 دقيقة");
    expect(formatDuration(252)).toBe("4.2 دقيقة");
    expect(formatDuration(300)).toBe("5 دقائق");
    expect(durationParts(90)).toEqual({ value: "1.5", unit: "دقيقة" });
  });
});
