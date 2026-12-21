/**
 * Number input as people type it on Arabic keyboards: Arabic-Indic digits
 * (٠-٩), Persian digits (۰-۹), the Arabic decimal separator «٫» and the Arabic
 * thousands separator «٬». These helpers turn such input into plain ASCII so
 * the server's own validation can then accept or reject it. They never round
 * and never guess beyond the rules written here.
 */

const ARABIC_INDIC_ZERO = 0x0660;
const PERSIAN_ZERO = 0x06f0;

/** Replaces Arabic-Indic and Persian digits with 0-9; everything else is left as is. */
export function toLatinDigits(value: string): string {
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= PERSIAN_ZERO ? code - PERSIAN_ZERO : code - ARABIC_INDIC_ZERO);
  });
}

/**
 * Prepares a typed amount ("١٨", "٢٥٫٥٠", "25,5", "١٬٢٥٠") for validation:
 * Latin digits, «٫» as ".", the Arabic thousands separator and spaces removed.
 * A comma («,» or «،») counts as the decimal point only when it is the one
 * separator and one or two digits follow it ("25,5" → "25.5"); "1,500" is left
 * as typed so validation rejects it instead of guessing what was meant.
 */
export function normalizeDecimalInput(value: string): string {
  let s = toLatinDigits(value.normalize("NFKC"))
    .replace(/[\s\u066C\u200E\u200F]/g, "")
    .replace(/\u066B/g, ".");
  const comma = /^(\d+)[,\u060C](\d{1,2})$/.exec(s);
  if (comma) s = `${comma[1]}.${comma[2]}`;
  return s;
}

/** A typed whole number (calories, counts): Latin digits, spaces removed. */
export function normalizeIntegerInput(value: string): string {
  return toLatinDigits(value).replace(/[\s\u066C\u200E\u200F]/g, "");
}

/**
 * A FormData value as a normalized number string, or the value unchanged when
 * it is not text (null or a file), so the schema still reports it.
 */
export function decimalField(value: FormDataEntryValue | null): FormDataEntryValue | null {
  return typeof value === "string" ? normalizeDecimalInput(value) : value;
}

export function integerField(value: FormDataEntryValue | null): FormDataEntryValue | null {
  return typeof value === "string" ? normalizeIntegerInput(value) : value;
}
