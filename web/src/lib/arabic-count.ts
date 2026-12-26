/**
 * Arabic counted nouns: «ختم واحد»، «ختمان»، «3 أختام»، «11 ختماً»، «100 ختم».
 * The category comes from the Arabic plural rules built into Intl (zero, one,
 * two, few = 3-10, many = 11-99, other), so it also holds for 103, 111 and so on.
 * Digits stay Western (0-9), as everywhere else in the dashboard.
 */
export type CountForms = {
  /** The whole phrase for one: «ختم واحد». */
  one: string;
  /** The whole phrase for two (dual): «ختمان». */
  two: string;
  /** After 3-10: «أختام». */
  few: string;
  /** After 11-99: «ختماً». */
  many: string;
  /** After 0, 100, 1000 and fractions: «ختم». */
  other: string;
};

const rules = new Intl.PluralRules("ar");

/** The noun alone, for a number shown separately (a big figure with a small unit). */
export function arabicNoun(n: number, forms: CountForms): string {
  const category = rules.select(n);
  if (category === "few") return forms.few;
  if (category === "many") return forms.many;
  return forms.other;
}

/** The number and the noun together, as one would say it. */
export function arabicCount(n: number, forms: CountForms): string {
  const category = rules.select(n);
  if (category === "one") return forms.one;
  if (category === "two") return forms.two;
  return `${n} ${arabicNoun(n, forms)}`;
}

export const STAMPS: CountForms = { one: "ختم واحد", two: "ختمان", few: "أختام", many: "ختماً", other: "ختم" };
export const CARDS: CountForms = { one: "بطاقة واحدة", two: "بطاقتان", few: "بطاقات", many: "بطاقة", other: "بطاقة" };
export const REWARDS: CountForms = { one: "مكافأة واحدة", two: "مكافأتان", few: "مكافآت", many: "مكافأة", other: "مكافأة" };
export const ITEMS: CountForms = { one: "صنف واحد", two: "صنفان", few: "أصناف", many: "صنفاً", other: "صنف" };
export const SECTIONS: CountForms = { one: "قسم واحد", two: "قسمان", few: "أقسام", many: "قسماً", other: "قسم" };
export const RATINGS: CountForms = { one: "تقييم واحد", two: "تقييمان", few: "تقييمات", many: "تقييماً", other: "تقييم" };
export const ORDERS: CountForms = { one: "طلب واحد", two: "طلبان", few: "طلبات", many: "طلباً", other: "طلب" };
export const CALLS: CountForms = { one: "نداء واحد", two: "نداءان", few: "نداءات", many: "نداءً", other: "نداء" };
export const DEVICES: CountForms = { one: "جهاز واحد", two: "جهازان", few: "أجهزة", many: "جهازاً", other: "جهاز" };
export const POINTS: CountForms = { one: "نقطة واحدة", two: "نقطتان", few: "نقاط", many: "نقطة", other: "نقطة" };
export const SECONDS: CountForms = { one: "ثانية واحدة", two: "ثانيتان", few: "ثوانٍ", many: "ثانية", other: "ثانية" };
export const MINUTES: CountForms = { one: "دقيقة واحدة", two: "دقيقتان", few: "دقائق", many: "دقيقة", other: "دقيقة" };

/**
 * A duration for a report figure: whole seconds under a minute («45» ثانية),
 * otherwise minutes with one decimal («4.2» دقيقة, «5» دقائق). Null means no data.
 */
export function durationParts(seconds: number | null): { value: string; unit: string } {
  if (seconds === null || !Number.isFinite(seconds)) return { value: "—", unit: "" };
  const s = Math.max(0, seconds);
  if (s < 59.5) {
    const whole = Math.round(s);
    return { value: String(whole), unit: arabicNoun(whole, SECONDS) };
  }
  const minutes = Math.round(s / 6) / 10;
  const text = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
  return { value: text, unit: arabicNoun(minutes, MINUTES) };
}

/** The same duration as one short phrase: «45 ثانية»، «4.2 دقيقة». */
export function formatDuration(seconds: number | null): string {
  const { value, unit } = durationParts(seconds);
  return unit ? `${value} ${unit}` : value;
}
