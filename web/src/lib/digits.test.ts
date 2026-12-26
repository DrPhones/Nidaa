import { describe, expect, it } from "vitest";
import { itemInputSchema, priceSchema } from "@/server/menu";
import { decimalField, integerField, normalizeDecimalInput, normalizeIntegerInput, toLatinDigits } from "./digits";

describe("toLatinDigits", () => {
  it("turns Arabic-Indic and Persian digits into 0-9 and leaves the rest", () => {
    expect(toLatinDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(toLatinDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
    expect(toLatinDigits("طلب ١٢٤-A")).toBe("طلب 124-A");
  });
});

describe("normalizeDecimalInput", () => {
  it("accepts prices typed on an Arabic keyboard", () => {
    expect(normalizeDecimalInput("١٨")).toBe("18");
    expect(normalizeDecimalInput("٢٥٫٥٠")).toBe("25.50");
    expect(normalizeDecimalInput("۲۵٫۵")).toBe("25.5");
    expect(normalizeDecimalInput(" 25.50 ")).toBe("25.50");
    expect(normalizeDecimalInput("١٬٢٥٠")).toBe("1250");
  });

  it("reads a comma as the decimal point only when one or two digits follow it", () => {
    expect(normalizeDecimalInput("25,5")).toBe("25.5");
    expect(normalizeDecimalInput("٢٥،٥٠")).toBe("25.50");
    expect(normalizeDecimalInput("1,500")).toBe("1,500");
    expect(normalizeDecimalInput("1,2,3")).toBe("1,2,3");
  });

  it("never rounds: too many decimals still fail the price rule", () => {
    for (const ok of ["١٨", "٢٥٫٥٠", "25,5", "٠"]) {
      expect(priceSchema.safeParse(normalizeDecimalInput(ok)).success).toBe(true);
    }
    for (const bad of ["١٢٫٣٤٥", "1,500", "-٥", "abc", "", "١e٣"]) {
      expect(priceSchema.safeParse(normalizeDecimalInput(bad)).success).toBe(false);
    }
  });
});

describe("normalizeIntegerInput", () => {
  it("turns typed whole numbers into Latin digits", () => {
    expect(normalizeIntegerInput("٦٥٠")).toBe("650");
    expect(normalizeIntegerInput(" ۱۲۴ ")).toBe("124");
    expect(normalizeIntegerInput("A-١٢")).toBe("A-12");
  });
});

describe("form fields", () => {
  it("normalizes text values and passes null and files through", () => {
    expect(decimalField("٢٥٫٥")).toBe("25.5");
    expect(integerField("١٢٤")).toBe("124");
    expect(decimalField(null)).toBeNull();
    const file = new File(["x"], "x.txt");
    expect(integerField(file)).toBe(file);
  });
});

describe("calories after normalization", () => {
  const base = { sectionId: "6f1c7a52-6a9e-4c55-9c33-0f0e2c3b1a11", nameAr: "قهوة", price: "5", allergens: [] };

  it("accepts Arabic digits and an empty field", () => {
    expect(itemInputSchema.parse({ ...base, calories: integerField("٣٥٠") }).calories).toBe(350);
    expect(itemInputSchema.parse({ ...base, calories: "" }).calories).toBeNull();
  });

  it("refuses bad values with an Arabic message", () => {
    for (const calories of ["abc", "-5", "3.5", "99999"]) {
      const result = itemInputSchema.safeParse({ ...base, calories: integerField(calories) });
      expect(result.success).toBe(false);
      const message = result.error?.issues[0]?.message ?? "";
      expect(message).toMatch(/[\u0600-\u06FF]/);
    }
  });
});
