import { foldForSearch } from "./arabic-search";

/**
 * Pairs photo files with menu items by the file's name, so a shop with a
 * hundred dishes does not choose each photo by hand. Names on files are typed
 * loosely: the words come in another order («برياني دجاج» for «دجاج برياني»),
 * with or without «ال», or spelled another way («ربيان» for «روبيان»).
 *
 * `sure` is true only for the same words; anything else is a guess the owner
 * is asked to look at. Each item gets one photo at most.
 */
export type PhotoMatch = { itemId: string; sure: boolean };

/** «شوربة البحريات (1).jpg» -> ["شوربه", "بحريات"] */
function wordsOf(name: string): string[] {
  return foldForSearch(name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/\(\d+\)/g, " "))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .map((word) => (word.length > 4 && word.startsWith("ال") ? word.slice(2) : word))
    .filter(Boolean);
}

/** 1 for the same word, less for a letter or two apart, 0 for different words. */
function alike(a: string, b: string): number {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (longest < 4) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  const score = 1 - row[b.length] / longest;
  return score >= 0.7 ? score : 0;
}

/** «حيدر اباد» becomes «حيدراباد» when the menu writes it as one word. */
function joinSplit(words: string[], known: { has(word: string): boolean }): string[] {
  const at = words.findIndex((word, i) => i + 1 < words.length && known.has(word + words[i + 1]));
  return at < 0 ? words : [...words.slice(0, at), words[at] + words[at + 1], ...words.slice(at + 2)];
}

/** Below this a guess is wrong more often than right, and the owner chooses. */
const ENOUGH = 0.65;

export function matchPhotos(files: string[], items: { id: string; nameAr: string; nameEn: string | null }[]): (PhotoMatch | null)[] {
  const names = items.flatMap((item) => [item.nameAr, item.nameEn].filter((n) => n !== null).map((n) => ({ id: item.id, words: wordsOf(n) }))).filter((n) => n.words.length > 0);
  // «دجاج» is in thirty names and tells little; «كورما» is in two and tells nearly all.
  const seen = new Map<string, number>();
  for (const name of names) for (const word of new Set(name.words)) seen.set(word, (seen.get(word) ?? 0) + 1);
  // A word the menu never uses weighs half: it may name another dish, or be only an extra word on the file.
  const weight = (word: string) => Math.log(1 + names.length / (seen.get(word) ?? 1)) * (seen.has(word) ? 1 : 0.5);
  const total = (words: string[]) => words.reduce((sum, word) => sum + weight(word), 0);

  const pairs: { file: number; id: string; score: number; sure: boolean }[] = [];
  files.forEach((file, index) => {
    const words = joinSplit(wordsOf(file), seen);
    if (words.length === 0) return;
    const same = [...words].sort().join(" ");
    for (const name of names) {
      if ([...name.words].sort().join(" ") === same) {
        pairs.push({ file: index, id: name.id, score: 2, sure: true });
        continue;
      }
      const left = [...words];
      let shared = 0;
      for (const word of name.words) {
        const scores = left.map((other) => alike(word, other));
        const best = Math.max(0, ...scores);
        if (best === 0) continue;
        const [other] = left.splice(scores.indexOf(best), 1);
        shared += best * (weight(word) + weight(other));
      }
      const score = shared / (total(name.words) + total(words));
      if (score >= ENOUGH) pairs.push({ file: index, id: name.id, score, sure: false });
    }
  });

  const result: (PhotoMatch | null)[] = files.map(() => null);
  const taken = new Set<string>();
  for (const pair of pairs.sort((a, b) => b.score - a.score || a.file - b.file)) {
    if (result[pair.file] || taken.has(pair.id)) continue;
    result[pair.file] = { itemId: pair.id, sure: pair.sure };
    taken.add(pair.id);
  }
  return result;
}
