// One checker per language, from the dictionary. German has its own treatment (german.ts).
import nspell from "nspell";
import { isGermanCompound, splitGerman } from "./german";

export interface Speller { correct(w: string): boolean; suggest(w: string): string[]; add(w: string): unknown }

export function makeSpeller(lang: string, aff: string, dic: string): Speller {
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

/** Suggestions for a wrong word, the most likely first. */
export const proposals = (s: Speller, raw: string) => [...new Set([...unrepeat(s, normWord(raw)), ...s.suggest(normWord(raw))])].slice(0, 6);

export const normWord = (w: string) => w.replace(/[’‘]/g, "'");

export function accepts(s: Speller, raw: string): boolean {
  const w = normWord(raw);
  if (s.correct(w) || s.correct(w.toLowerCase())) return true;
  // compound words: "est-ce", "peut-être", "Jean-Pierre" → each piece must be correct
  if (w.includes("-")) return w.split("-").filter(Boolean).every((p) => p.length < 2 || s.correct(p) || s.correct(p.toLowerCase()));
  return false;
}
