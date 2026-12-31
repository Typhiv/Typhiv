// One checker per language, from the dictionary. German has its own treatment (german.ts).
import nspell from "nspell";
import { isGermanCompound, splitGerman } from "./german";

export interface Speller { correct(w: string): boolean; suggest(w: string): string[]; add(w: string): unknown; /** Words written as they sound (French only). */ sounds?: boolean }

export function makeSpeller(lang: string, aff: string, dic: string): Speller {
  if (lang === "fr") return Object.assign(nspell(aff, dic) as Speller, { sounds: true });
  if (lang !== "de") return nspell(aff, dic);
  const d = splitGerman(dic);
  const words = nspell(aff, d.words), ends = nspell(aff, d.ends);
  return {
    // A start alone is accepted: "Rechtschreib- und Grammatikprüfung".
    correct: (w) => words.correct(w) || d.begins.has(w) || isGermanCompound(w, d, (x) => ends.correct(x)),
    suggest: (w) => words.suggest(w),
    add: (w) => words.add(w),
  };
}

/**
 * Letter held down ("composéeeee"): the dictionary offers nothing, or a lengthened word. We first try the word
 * with that letter once, twice, or not at all after its accented variant ("é" then "eeee").
 */
export function unrepeat(s: Speller, raw: string): string[] {
  const plain = (c: string) => c.toLowerCase().normalize("NFD")[0];
  let forms = [""];
  let long = false;
  for (const [run] of raw.matchAll(/(.)\1*/gsu)) {
    const c = [...run][0]!, n = [...run].length;
    if (n > 2) long = true;
    forms = forms.flatMap((p) => (n < 2 ? [p + run] : [p + c, p + c + c, ...(n > 2 && p && plain(p.at(-1)!) === plain(c) ? [p] : [])])).slice(0, 48);
  }
  return long ? forms.filter((w) => w !== raw && accepts(s, w)) : [];
}

/** French spellings of one sound. */
const SOUNDS = [["a", "â"], ["o", "ô", "au", "eau"], ["é", "è", "ê", "ai", "ei"], ["an", "en", "am", "em"], ["in", "ain", "ein", "im", "yn", "ym"], ["i", "y", "î"], ["f", "ff", "ph"], ["s", "ss", "c", "ç", "sc"], ["k", "c", "qu"], ["g", "j", "ge"], ["t", "tt", "th"], ["l", "ll"], ["m", "mm"], ["n", "nn"], ["p", "pp"], ["r", "rr"], ["z", "s"]];

/**
 * Word written as it sounds ("fotte" → "faute"): the dictionary only looks one letter away. One or two sounds are written
 * otherwise; only real words are kept, those with the fewest changes first.
 */
export function soundsLike(s: Speller, raw: string): string[] {
  const word = raw.toLowerCase();
  if (!s.sounds || word.length < 4 || word.length > 16 || /[^\p{L}]/u.test(word)) return [];
  const big = raw[0] !== word[0], found = new Set<string>();
  // Each change is made after the previous one: the same letters are never rewritten twice.
  const change = (w: string, from: number, left: number): void => {
    for (let i = from; i < w.length; i++) for (const group of SOUNDS) {
      // The longest spelling written there: "eau" is not "au" after an "e", nor "tt" two "t".
      const here = group.filter((g) => w.startsWith(g, i)).sort((a, b) => b.length - a.length)[0];
      if (!here || (i && group.includes(w.slice(i - 1, i + here.length)))) continue;
      for (const other of group) {
        if (other === here) continue;
        const next = w.slice(0, i) + other + w.slice(i + here.length);
        if (left === 1) { if (s.correct(next)) found.add(next); } else change(next, i + other.length, left - 1);
      }
    }
  };
  change(word, 0, 1);
  change(word, 0, 2);
  return [...found].map((w) => (big ? w[0]!.toUpperCase() + w.slice(1) : w));
}

/**
 * Suggestions for a wrong word, the most likely first: letters held down, words that sound the same, then the others.
 * What the dictionary found itself is trusted first; otherwise two words at most are added.
 */
export function proposals(s: Speller, raw: string): string[] {
  const w = normWord(raw), usual = s.suggest(w).slice(0, 6), same = soundsLike(s, w);
  const known = same.filter((x) => usual.includes(x));
  return [...new Set([...unrepeat(s, w), ...(known.length ? known : same.slice(0, 2)), ...usual])].slice(0, 6);
}

export const normWord = (w: string) => w.replace(/[’‘]/g, "'");

export function accepts(s: Speller, raw: string): boolean {
  const w = normWord(raw);
  if (s.correct(w) || s.correct(w.toLowerCase())) return true;
  // compound words: "est-ce", "peut-être", "Jean-Pierre" → each piece must be correct
  if (w.includes("-")) return w.split("-").filter(Boolean).every((p) => p.length < 2 || s.correct(p) || s.correct(p.toLowerCase()));
  return false;
}
