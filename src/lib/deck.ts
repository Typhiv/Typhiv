// Slide sorter and "slide too full" alert: rules without side effects, tested alone. The text itself is read and written by
// the engine (crates/typhive-core/src/deck.rs).
import type { DeckChange, DeckSlide, DeckSlot, PageOut } from "../api";

/** A slide that does not fit: `at` = page to look at (from 0), `page` = page given to the engine to split it. */
export interface FullSlide { kind: "overflow" | "small"; at: number; page: number }

/** One alert per slide, even if it spills over several pages or several steps. */
export function fullSlides(pages: Pick<PageOut, "full" | "group">[]): FullSlide[] {
  const out: FullSlide[] = [];
  let last = -2, group: number | null = null;
  pages.forEach((p, i) => {
    if (!p.full) return;
    const g = p.group ?? null;
    const same = (p.full === "overflow" && last === i - 1 && out.at(-1)?.kind === "overflow") || (g !== null && g === group);
    if (!same) {
      let at = i;
      if (p.full === "overflow") while (at > 0 && pages[at]?.full === "overflow") at--;
      out.push({ kind: p.full, at, page: i });
    }
    last = i;
    group = g;
  });
  return out;
}

/** Number shown for the slide that holds page `at`: hidden slides and pages that spill over do not count. */
export function slideNumber(slides: DeckSlide[], at: number): number {
  const seen = slides.filter((s) => !s.hidden && s.page !== null), k = seen.findIndex((s) => s.page! >= at);
  return (k < 0 ? seen.length - 1 : k) + 1;
}

export const startOrder = (slides: DeckSlide[]): DeckSlot[] => slides.map((s, piece) => ({ piece, hidden: s.hidden }));

export const sameOrder = (a: DeckSlot[], b: DeckSlot[]) => a.length === b.length && a.every((x, k) => x.piece === b[k]!.piece && x.hidden === b[k]!.hidden);

/** Moves the slide `from` so that it lands before the one that is at `to` (`to` = length: at the end). */
export function moveSlide(order: DeckSlot[], from: number, to: number): DeckSlot[] {
  if (from === to || from + 1 === to || !order[from]) return order;
  const out = [...order];
  const [x] = out.splice(from, 1);
  out.splice(to > from ? to - 1 : to, 0, x!);
  return out;
}

export const repeatSlide = (order: DeckSlot[], at: number): DeckSlot[] => [...order.slice(0, at + 1), { ...order[at]!, hidden: false }, ...order.slice(at + 1)];
export const toggleSlide = (order: DeckSlot[], at: number): DeckSlot[] => order.map((s, k) => (k === at ? { ...s, hidden: !s.hidden } : s));
/** Only a copy made in this window can be taken away: nothing the user wrote is ever deleted here. */
export const isCopy = (order: DeckSlot[], at: number) => order.findIndex((s) => s.piece === order[at]?.piece) < at;

/** Slide with a setting (`#set`…) that this order would cross: the engine would refuse it, we say so at once. */
export function blockedBy(order: DeckSlot[], slides: DeckSlide[]): DeckSlide | null {
  for (const [at, s] of order.entries()) {
    const own = slides[s.piece];
    if (!own?.settings) continue;
    if (s.hidden !== own.hidden || order.slice(0, at).some((x) => x.piece > s.piece) || order.slice(at + 1).some((x) => x.piece < s.piece)) return own;
  }
  return null;
}

/** Settings prepared for the slides, by place in the text. */
export type Settings = Record<number, { enter?: string; reveal?: string; steps?: number[] }>;

/** The slide as it will be once saved. */
export function withSettings(s: DeckSlide, o: Settings[number] | undefined): DeckSlide {
  if (!o) return s;
  return { ...s, enter: o.enter === undefined ? s.enter : o.enter || null, reveal: o.reveal === undefined ? s.reveal : o.reveal || null, points: s.points.map((p, k) => ({ ...p, step: o.steps?.[k] ?? p.step })) };
}

/** Steps without a gap (1 = there from the start): what the engine writes. */
export function ranks(steps: number[]): number[] {
  const seen = [...new Set(steps.filter((k) => k > 1))].sort((a, b) => a - b);
  return steps.map((k) => (k > 1 ? seen.indexOf(k) + 2 : 1));
}

/** What really changes, to give to the engine. */
export function changesOf(slides: DeckSlide[], all: Settings): DeckChange[] {
  return slides.flatMap((s, piece) => {
    const w = withSettings(s, all[piece]), out: DeckChange = { piece };
    if (w.enter !== s.enter) out.enter = w.enter ?? "";
    if (w.reveal !== s.reveal) out.reveal = w.reveal ?? "";
    const now = ranks(w.points.map((p) => p.step));
    if (now.some((k, i) => k !== s.points[i]!.step)) out.steps = now;
    return Object.keys(out).length > 1 ? [out] : [];
  });
}

/** Smallest replacement that turns one text into the other (the cursor and Ctrl+Z stay meaningful). */
export function changeOf(before: string, after: string): { from: number; to: number; insert: string } {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) from++;
  let end = 0;
  while (end < before.length - from && end < after.length - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

/** Windows line endings kept, if the file has them. */
export const likeEol = (before: string, after: string) => (before.includes("\r\n") ? after.replace(/\r?\n/g, "\r\n") : after);
