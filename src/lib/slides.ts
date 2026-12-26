// PDF pages → slides: the steps of one slide (step-by-step appearance, `group` given by the engine)
// only count as one. Rules without side effects, tested alone.
import { diapoInsert } from "./annotations";
import type { NotePlace } from "../api";
import { t } from "../i18n";

export interface Slide { first: number; last: number }

/** Slides of the document: consecutive pages with the same `group` = a single slide. */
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

/** Shown on hover over the number of pages, when steps are folded. */
export const STEPS_HINT = "Une diapositive en plusieurs étapes est montrée une fois, complète. La présentation et le PDF gardent une page par étape.";

/** Pages of the preview: a slide in several steps appears once, complete (`folded`, decided by the engine). */
export const previewPages = <P extends { folded?: boolean }>(pages: P[]): P[] => (pages.some((p) => p.folded) ? pages.filter((p) => !p.folded) : pages);

/** Page of the preview (starting from 1) where page `n` of the document can be seen: the complete slide, for one of its steps. */
export function shownPage(pages: { folded?: boolean }[], n: number): number {
  let k = n - 1;
  while (pages[k]?.folded && k + 1 < pages.length) k++;
  return k + 1;
}

/** Slide containing page `i` (index in `slides`). */
export function slideAt(slides: Slide[], i: number): number {
  const k = slides.findIndex((s) => i >= s.first && i <= s.last);
  return k < 0 ? Math.max(0, slides.length - 1) : k;
}

/** "Slide 3 / 12", and the step if the slide has several. */
export function position(slides: Slide[], i: number): { slide: number; slides: number; step: number; steps: number } {
  const k = slideAt(slides, i);
  const s = slides[k] ?? { first: 0, last: 0 };
  return { slide: k + 1, slides: slides.length, step: Math.min(Math.max(i - s.first + 1, 1), s.last - s.first + 1), steps: s.last - s.first + 1 };
}

/** Short text "3 / 12" or "3 / 12 · 2/3" (step), for the corner of the presentation. */
export function positionLabel(slides: Slide[], i: number): string {
  const p = position(slides, i);
  return p.steps > 1 ? `${p.slide} / ${p.slides} · ${p.step}/${p.steps}` : `${p.slide} / ${p.slides}`;
}

/** Page of the next slide (its first step), or previous (its last step); `null`: there is none. */
export function slideJump(slides: Slide[], i: number, dir: 1 | -1): number | null {
  const k = slideAt(slides, i) + dir;
  const s = slides[k];
  return s ? (dir > 0 ? s.first : s.last) : null;
}

/** Notes to show for page `i` (those of the page, otherwise those of another step of the same slide). */
export function notesAt(pages: { notes?: string | null }[], slides: Slide[], i: number): string {
  if (pages[i]?.notes) return pages[i]!.notes!;
  const s = slides[slideAt(slides, i)];
  if (!s) return "";
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.notes) return pages[k]!.notes!;
  return "";
}

/** Actions of the keys during the presentation (both windows). */
export type PresentKey = "next" | "prev" | "first" | "last" | "black" | "white" | "laser" | "grid" | "pen" | "play" | "mute" | "quit";
export function presentKey(key: string): PresentKey | null {
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) return "next";
  if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) return "prev";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  if (key === "b" || key === "B" || key === ".") return "black"; // ".": "black screen" key of remote controls
  if (key === "w" || key === "W" || key === ",") return "white";
  if (key === "l" || key === "L") return "laser";
  if (key === "g" || key === "G") return "grid";
  if (key === "d" || key === "D") return "pen";
  if (key === "k" || key === "K") return "play"; // as on YouTube (space moves forward)
  if (key === "m" || key === "M") return "mute";
  if (key === "Escape") return "quit";
  return null;
}

/**
 * Where we are, in plain words, for the presenter screen: "Slide 2 of 5", "Step 1 of 3", and how many presses
 * on "Next" are left before the end (before: "2 / 5 · 1/3", one did not know what each number counted).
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
 * Place of the note shown for page `i` (same choice as `notesAt`), or null: it cannot be edited from here.
 * An emptied note (`#notes[]`) keeps its place: one writes in it again, without adding a second one.
 */
export function noteAtPage(pages: { notes?: string | null; noteAt?: NotePlace }[], slides: Slide[], i: number): NotePlace | null {
  if (pages[i]?.notes) return pages[i]!.noteAt ?? null;
  const s = slides[slideAt(slides, i)];
  if (!s) return null;
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.notes) return pages[k]!.noteAt ?? null;
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.noteAt) return pages[k]!.noteAt!;
  return null;
}

/** Note written as plain text: the characters Typst would understand differently are protected. */
export const plainNote = (text: string) =>
  text.replace(/[\\#$*_`<>@[\]~]|\/(?=[/*])/g, "\\$&").replace(/^([ \t]*)([=+\-/])(?=\s|=)/gm, "$1\\$2");

/** Typed line breaks: kept (Typst would replace them with a space), except around lists and empty lines. */
export function noteLines(text: string): string {
  const lines = text.split(/\r?\n/);
  const own = (l: string | undefined) => !l?.trim() || /^\s*([-+/=]|\d+\.)/.test(l);
  return lines.map((l, k) => (k === lines.length - 1 || own(l) || own(lines[k + 1]) || /\\\s*$/.test(l) ? l : `${l} \\`)).join("\n");
}

/** Import to add so that `#notes` exists in this file (null: it is already there). */
export function notesImport(text: string, file: string): { at: number; insert: string } | null {
  const has = [...text.matchAll(/^[ \t]*#import\s+"\/?diapo\.typ"\s*(:[^\n]*)?/gm)];
  if (has.some((m) => /\*|[:(,\s]notes(?![\w-])/.test(m[1] ?? ""))) return null;
  if (!has.length) return diapoInsert(text, file);
  const at = has[0]!.index!;
  return { at, insert: `#import "${/[\\/]/.test(file) ? "/diapo.typ" : "diapo.typ"}": notes\n` };
}

/** Balanced `[ ]` brackets (not counting `\[`): otherwise the edited note would close the `#notes[…]` too early. */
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

/** Stopwatch with a planned duration: "ok", "bientôt" (less than 10 % of the time, 2 minutes at most, left) or "dépassé". */
export function timeState(elapsedMs: number, plannedMin: number): "ok" | "soon" | "over" {
  if (!(plannedMin > 0)) return "ok";
  const total = plannedMin * 60_000;
  if (elapsedMs >= total) return "over";
  return total - elapsedMs <= Math.min(total * 0.1, 120_000) ? "soon" : "ok";
}
