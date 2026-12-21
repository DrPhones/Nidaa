import { toLatinDigits } from "./digits";

/** The menu link rule, the same as the server's (newEstablishmentSchema). */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{2,39}$/;

/**
 * A valid menu link close to what was typed («Ward Cafe» → «ward-cafe»), or
 * null when nothing usable is left (Arabic letters only, or too short).
 * Only a suggestion: the owner sees it and decides.
 */
export function suggestSlug(typed: string): string | null {
  const slug = toLatinDigits(typed)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s_.]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return SLUG_PATTERN.test(slug) ? slug : null;
}
