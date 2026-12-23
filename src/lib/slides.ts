// Pages du PDF → diapositives : les étapes d'une même diapositive (apparition pas à pas, `group` donné par le moteur)
// ne comptent que pour une. Règles sans effet de bord, testées seules.
import { diapoInsert } from "./annotations";
import type { NotePlace } from "../api";
import { t } from "../i18n";

export interface Slide { first: number; last: number }

/** Diapositives du document : pages qui se suivent avec le même `group` = une seule diapositive. */
export function slidesOf(pages: { group?: number | null }[]): Slide[] {
  const out: Slide[] = [];
  pages.forEach((p, i) => {
    const prev = out[out.length - 1];
    const g = p.group ?? null;
    if (prev && g !== null && pages[prev.last]?.group === g && prev.last === i - 1) prev.last = i;
    else out.push({ first: i, last: i });
  });
  return out;
}

/** Diapositive qui contient la page `i` (index dans `slides`). */
export function slideAt(slides: Slide[], i: number): number {
  const k = slides.findIndex((s) => i >= s.first && i <= s.last);
  return k < 0 ? Math.max(0, slides.length - 1) : k;
}

/** « Diapositive 3 / 12 », et l'étape si la diapositive en a plusieurs. */
export function position(slides: Slide[], i: number): { slide: number; slides: number; step: number; steps: number } {
  const k = slideAt(slides, i);
  const s = slides[k] ?? { first: 0, last: 0 };
  return { slide: k + 1, slides: slides.length, step: Math.min(Math.max(i - s.first + 1, 1), s.last - s.first + 1), steps: s.last - s.first + 1 };
}

/** Texte court « 3 / 12 » ou « 3 / 12 · 2/3 » (étape), pour le coin de la présentation. */
export function positionLabel(slides: Slide[], i: number): string {
  const p = position(slides, i);
  return p.steps > 1 ? `${p.slide} / ${p.slides} · ${p.step}/${p.steps}` : `${p.slide} / ${p.slides}`;
}

/** Page de la diapositive suivante (sa première étape), ou précédente (sa dernière étape) ; `null` : il n'y en a pas. */
export function slideJump(slides: Slide[], i: number, dir: 1 | -1): number | null {
  const k = slideAt(slides, i) + dir;
  const s = slides[k];
  return s ? (dir > 0 ? s.first : s.last) : null;
}

/** Notes à montrer pour la page `i` (celles de la page, sinon celles d'une autre étape de la même diapositive). */
export function notesAt(pages: { notes?: string | null }[], slides: Slide[], i: number): string {
  if (pages[i]?.notes) return pages[i]!.notes!;
  const s = slides[slideAt(slides, i)];
  if (!s) return "";
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.notes) return pages[k]!.notes!;
  return "";
}

/** Actions des touches pendant la présentation (les deux fenêtres). */
export type PresentKey = "next" | "prev" | "first" | "last" | "black" | "white" | "laser" | "grid" | "pen" | "play" | "mute" | "quit";
export function presentKey(key: string): PresentKey | null {
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) return "next";
  if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) return "prev";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  if (key === "b" || key === "B" || key === ".") return "black"; // « . » : touche « écran noir » des télécommandes
  if (key === "w" || key === "W" || key === ",") return "white";
  if (key === "l" || key === "L") return "laser";
  if (key === "g" || key === "G") return "grid";
  if (key === "d" || key === "D") return "pen";
  if (key === "k" || key === "K") return "play"; // comme sur YouTube (l'espace avance)
  if (key === "m" || key === "M") return "mute";
  if (key === "Escape") return "quit";
  return null;
}

/**
 * Où l'on en est, en clair, pour l'écran du présentateur : « Diapositive 2 sur 5 », « Étape 1 sur 3 », et combien d'appuis
 * sur « Suivante » restent avant la fin (avant : « 2 / 5 · 1/3 », on ne savait pas ce que comptait chaque nombre).
 */
export function positionText(slides: Slide[], i: number, n: number): { slide: string; step: string | null; left: string } {
  const p = position(slides, i);
  const left = Math.max(0, n - 1 - i);
  return {
    slide: t("Diapositive {k} sur {n}", { k: p.slide, n: p.slides }),
    step: p.steps > 1 ? t("Étape {k} sur {n}", { k: p.step, n: p.steps }) : null,
    left: left === 0 ? t("Dernière page") : left === 1 ? t("Encore 1 clic avant la fin") : t("Encore {n} clics avant la fin", { n: left }),
  };
}

/**
 * Endroit de la note montrée pour la page `i` (même choix que `notesAt`), ou null : elle ne peut pas être retouchée d'ici.
 * Une note vidée (`#notes[]`) garde son endroit : on y écrit de nouveau, sans en ajouter une deuxième.
 */
export function noteAtPage(pages: { notes?: string | null; noteAt?: NotePlace }[], slides: Slide[], i: number): NotePlace | null {
  if (pages[i]?.notes) return pages[i]!.noteAt ?? null;
  const s = slides[slideAt(slides, i)];
  if (!s) return null;
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.notes) return pages[k]!.noteAt ?? null;
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.noteAt) return pages[k]!.noteAt!;
  return null;
}

/** Note écrite comme du simple texte : les signes que Typst comprendrait autrement sont protégés. */
export const plainNote = (text: string) =>
  text.replace(/[\\#$*_`<>@[\]~]|\/(?=[/*])/g, "\\$&").replace(/^([ \t]*)([=+\-/])(?=\s|=)/gm, "$1\\$2");

/** Retours à la ligne tapés : gardés (Typst les remplacerait par une espace), sauf autour des listes et des lignes vides. */
export function noteLines(text: string): string {
  const lines = text.split(/\r?\n/);
  const own = (l: string | undefined) => !l?.trim() || /^\s*([-+/=]|\d+\.)/.test(l);
  return lines.map((l, k) => (k === lines.length - 1 || own(l) || own(lines[k + 1]) || /\\\s*$/.test(l) ? l : `${l} \\`)).join("\n");
}

/** Import à ajouter pour que `#notes` existe dans ce fichier (null : il y est déjà). */
export function notesImport(text: string, file: string): { at: number; insert: string } | null {
  const has = [...text.matchAll(/^[ \t]*#import\s+"\/?diapo\.typ"\s*(:[^\n]*)?/gm)];
  if (has.some((m) => /\*|[:(,\s]notes(?![\w-])/.test(m[1] ?? ""))) return null;
  if (!has.length) return diapoInsert(text, file);
  const at = has[0]!.index!;
  return { at, insert: `#import "${/[\\/]/.test(file) ? "/diapo.typ" : "diapo.typ"}": notes\n` };
}

/** Crochets `[ ]` équilibrés (sans compter `\[`) : sinon la note retouchée fermerait trop tôt le `#notes[…]`. */
export function bracketsOk(text: string): boolean {
  let d = 0;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (c === "\\") { k++; continue; }
    if (c === "[") d++;
    else if (c === "]" && --d < 0) return false;
  }
  return d === 0;
}

/** Chronomètre avec durée prévue : « ok », « bientôt » (moins de 10 % du temps, au plus 2 minutes, restant) ou « dépassé ». */
export function timeState(elapsedMs: number, plannedMin: number): "ok" | "soon" | "over" {
  if (!(plannedMin > 0)) return "ok";
  const total = plannedMin * 60_000;
  if (elapsedMs >= total) return "over";
  return total - elapsedMs <= Math.min(total * 0.1, 120_000) ? "soon" : "ok";
}
