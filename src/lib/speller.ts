// Un correcteur par langue, à partir du dictionnaire. L'allemand a son traitement à part (german.ts).
import nspell from "nspell";
import { isGermanCompound, splitGerman } from "./german";

export interface Speller { correct(w: string): boolean; suggest(w: string): string[]; add(w: string): unknown }

export function makeSpeller(lang: string, aff: string, dic: string): Speller {
  if (lang !== "de") return nspell(aff, dic);
  const d = splitGerman(dic);
  const words = nspell(aff, d.words), ends = nspell(aff, d.ends);
  return {
    // Un début seul est accepté : « Rechtschreib- und Grammatikprüfung ».
    correct: (w) => words.correct(w) || d.begins.has(w) || isGermanCompound(w, d, (x) => ends.correct(x)),
    suggest: (w) => words.suggest(w),
    add: (w) => words.add(w),
  };
}

export const normWord = (w: string) => w.replace(/[’‘]/g, "'");

export function accepts(s: Speller, raw: string): boolean {
  const w = normWord(raw);
  if (s.correct(w) || s.correct(w.toLowerCase())) return true;
  // mots composés : « est-ce », « peut-être », « Jean-Pierre » → chaque morceau doit être correct
  if (w.includes("-")) return w.split("-").filter(Boolean).every((p) => p.length < 2 || s.correct(p) || s.correct(p.toLowerCase()));
  return false;
}
