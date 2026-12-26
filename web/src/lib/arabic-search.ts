/**
 * Search as people type it: hamza forms, ة/ه, ى/ي, diacritics, tatweel, letter
 * case and Arabic digits do not matter, so «قهوه» finds «قهوة» and «اسبريسو»
 * finds «إسبريسو».
 */
import { toLatinDigits } from "./digits";

export function foldForSearch(text: string): string {
  return toLatinDigits(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036F\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىئ]/g, "ي")
    .replace(/ؤ/g, "و")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Every word of the query appears somewhere in the text. An empty query matches all. */
export function matchesSearch(folded: string, query: string): boolean {
  return foldForSearch(query)
    .split(" ")
    .every((word) => folded.includes(word));
}
