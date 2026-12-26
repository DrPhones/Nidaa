/**
 * The customer's language. Arabic is the default and the original; English says
 * the same. Shops' own words (names, descriptions) come from the shop in both
 * languages, and fall back to Arabic where the shop wrote no English.
 */
export type Lang = "ar" | "en";
export const LANG_COOKIE = "lang";

export function isLang(value: unknown): value is Lang {
  return value === "ar" || value === "en";
}

/** The shop's own text in `lang`, or in Arabic when there is no translation. */
export function pick(lang: Lang, ar: string, en: string | null | undefined): string {
  return lang === "en" && en ? en : ar;
}

export const dir = (lang: Lang) => (lang === "ar" ? "rtl" : "ltr");
/** Riyals: "ر.س" in Arabic, "SAR" in English. */
export const currency = (lang: Lang) => (lang === "ar" ? "ر.س" : "SAR");
