import { describe, expect, it } from "vitest";
import { MAX_TABLE_ROWS, parseMenuTable, readPrice, splitCells } from "./menu-table";

describe("a menu pasted from Excel", () => {
  it("reads tabbed cells, skips the titles, and continues a merged section", () => {
    const { rows, problems } = parseMenuTable("القسم\tالصنف\tالسعر\tEnglish\nقهوة\tلاتيه\t١٧٫٥٠\tLatte\n\tموكا\t19 ر.س\n\nحلى\tكوكيز\t9\t\tبالشوكولاتة\t٣٥٠ سعرة\n");
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { section: "قهوة", nameAr: "لاتيه", price: "17.50", nameEn: "Latte", descriptionAr: null, calories: null },
      { section: "قهوة", nameAr: "موكا", price: "19", nameEn: null, descriptionAr: null, calories: null },
      { section: "حلى", nameAr: "كوكيز", price: "9", nameEn: null, descriptionAr: "بالشوكولاتة", calories: 350 },
    ]);
  });

  it("reads CSV with quotes, commas inside a cell and a byte order mark", () => {
    expect(splitCells('\uFEFFقهوة,"لاتيه, ""كبير""",22\r\n"سطر\nثان",x,1')).toEqual([
      ["قهوة", 'لاتيه, "كبير"', "22"],
      ["سطر ثان", "x", "1"],
    ]);
  });

  it("names the row of every problem instead of guessing", () => {
    const { rows, problems } = parseMenuTable("قهوة\tلاتيه\tسبعة\nقهوة\t\t5\nقهوة\tشاي\t-3\nقهوة\tكرك\t4.555\nقهوة\tماء\t2");
    // The first row has no digits in its price, so it is taken for titles.
    expect(rows.map((r) => r.nameAr)).toEqual(["ماء"]);
    expect(problems.map((p) => p.row)).toEqual([2, 3, 4]);
  });

  it("reads amounts exactly", () => {
    const cases: [string, string | null][] = [["1,250.00", "1250.00"], ["12,5", "12.5"], ["SAR 12", "12"], ["٧", "7"], ["12-15", null], ["", null], ["1.2.3", null]];
    for (const [raw, amount] of cases) expect(readPrice(raw)).toBe(amount);
  });

  it("limits one paste", () => {
    const text = Array.from({ length: MAX_TABLE_ROWS + 1 }, (_, i) => `ق\tصنف ${i}\t1`).join("\n");
    expect(parseMenuTable(text).problems).toHaveLength(1);
  });
});
