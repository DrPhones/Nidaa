import { describe, expect, it } from "vitest";
import { foldForSearch, matchesSearch } from "./arabic-search";

describe("menu search", () => {
  const found = (text: string, query: string) => matchesSearch(foldForSearch(text), query);

  it("ignores hamza, ta marbuta, alef maqsura, diacritics and case", () => {
    expect(found("إسبريسو مزدوج Double Espresso", "اسبريسو")).toBe(true);
    expect(found("قهوة سعودية", "قهوه")).toBe(true);
    expect(found("حلى اليوم", "حلي")).toBe(true);
    expect(found("كُنافة", "كنافه")).toBe(true);
    expect(found("Flat White", "flat WHITE")).toBe(true);
    expect(found("بوكس 6 قطع", "٦ قطع")).toBe(true);
  });

  it("needs every word, in any order, and shows all for an empty query", () => {
    expect(found("لاتيه بارد كبير", "كبير لاتيه")).toBe(true);
    expect(found("لاتيه بارد", "لاتيه حار")).toBe(false);
    expect(found("أي شيء", "  ")).toBe(true);
  });
});
