// Transitions of the presentation (own screen, audience window): one effect between two slides, one for the steps of a slide.
// Both off by default, chosen in the "Formatting" panel. The web export has its own copy (web_export.html).
export type Effect = "none" | "fade" | "slide" | "wipe" | "zoom";
export interface Transitions { slide: Effect; step: Effect }
export interface Move { effect: Effect; back: boolean; step: boolean }
export const EFFECTS: [Effect, string][] = [["none", "Aucun effet"], ["fade", "Fondu"], ["slide", "Glissement"], ["wipe", "Balayage"], ["zoom", "Zoom léger"]];
export const NO_MOVE: Move = { effect: "none", back: false, step: false };
const MS: Record<Effect, number> = { none: 0, fade: 280, slide: 380, wipe: 420, zoom: 320 };

export const effect = (v: unknown): Effect => EFFECTS.find(([k]) => k === v)?.[0] ?? "none";
export const transitionsOf = (prefs: Record<string, unknown>): Transitions => ({ slide: effect(prefs["slideEffect"]), step: effect(prefs["stepEffect"]) });

/** Effect of a page: its own if the slide has one (deck_look.rs), otherwise that of the whole presentation. */
export const enterOf = (tr: Transitions, page: { enter?: string | null } | undefined): Effect => (page?.enter ? effect(page.enter) : tr.slide);

/** Which effect to play from page `from` to page `to`: two steps of the same slide, or two slides. Going back undoes the arrival of the slide left. */
export function moveOf(tr: Transitions, pages: { group?: number | null; enter?: string | null; reveal?: string | null }[], from: number | null, to: number): Move {
  if (from === null || from === to || !pages[from] || !pages[to]) return NO_MOVE;
  const g = pages[to]!.group ?? null, step = g !== null && pages[from]!.group === g;
  const later = pages[Math.max(from, to)]!;
  return { effect: step ? (later.reveal ? effect(later.reveal) : tr.step) : enterOf(tr, later), back: to < from, step };
}

/** Part of the page, from 0 to 1. */
export interface Area { x: number; y: number; w: number; h: number }
const WHOLE: Area = { x: 0, y: 0, w: 1, h: 1 };

/**
 * What changed between two steps (two images of w × h pixels, RGBA): one area per group of lines. Only this moves, the rest
 * of the slide stays still. A page number that changes at the very top or bottom does not count.
 */
export function changedAreas(a: ArrayLike<number>, b: ArrayLike<number>, w: number, h: number): Area[] {
  const rows: { y0: number; y1: number; x0: number; x1: number }[] = [];
  for (let y = 0; y < h; y++) {
    let x0 = -1, x1 = -1;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      if (Math.abs(a[p]! - b[p]!) + Math.abs(a[p + 1]! - b[p + 1]!) + Math.abs(a[p + 2]! - b[p + 2]!) > 24) { if (x0 < 0) x0 = x; x1 = x; }
    }
    if (x0 < 0) continue;
    const last = rows[rows.length - 1];
    if (last && y - last.y1 <= h * 0.05) { last.y1 = y; last.x0 = Math.min(last.x0, x0); last.x1 = Math.max(last.x1, x1); }
    else rows.push({ y0: y, y1: y, x0, x1 });
  }
  const inside = rows.filter((r) => r.y0 < h * 0.91 && r.y1 > h * 0.07);
  return (inside.length ? inside : rows).map((r) => {
    const x = Math.max(0, r.x0 - 2), y = Math.max(0, r.y0 - 2);
    return { x: x / w, y: y / h, w: (Math.min(w, r.x1 + 3) - x) / w, h: (Math.min(h, r.y1 + 3) - y) / h };
  });
}

/** Comparing small copies is enough, and takes a few milliseconds even on a very large screen. */
function compare(a: HTMLCanvasElement, b: HTMLCanvasElement): Area[] {
  const w = 480, h = Math.max(1, Math.round((w * b.height) / b.width));
  const read = (c: HTMLCanvasElement) => {
    const s = document.createElement("canvas");
    s.width = w; s.height = h;
    const g = s.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(c, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  };
  return changedAreas(read(a), read(b), w, h);
}

/** Copy of a part of a page: the page itself may be released as soon as another one takes its place. */
function cut(c: HTMLCanvasElement, r: Area): HTMLCanvasElement {
  const x = Math.floor(r.x * c.width), y = Math.floor(r.y * c.height);
  const w = Math.max(1, Math.min(c.width - x, Math.ceil(r.w * c.width))), h = Math.max(1, Math.min(c.height - y, Math.ceil(r.h * c.height)));
  const out = document.createElement("canvas");
  out.width = w; out.height = h;
  out.getContext("2d")!.drawImage(c, x, y, w, h, 0, 0, w, h);
  out.style.cssText = `position:absolute;left:${(x / c.width) * 100}%;top:${(y / c.height) * 100}%;width:${(w / c.width) * 100}%;height:${(h / c.height) * 100}%`;
  return out;
}

/** The new content before it arrives. Between two slides the page crosses the screen; a step only moves a little. */
export function startOf(kind: Effect, step: boolean): Keyframe {
  if (kind === "slide") return step ? { transform: "translateX(60px)", opacity: 0 } : { transform: "translateX(100%)" };
  if (kind === "wipe") return { clipPath: "inset(0 100% 0 0)" };
  if (kind === "zoom") return { transform: "scale(0.9)", opacity: 0 };
  return { opacity: 0 };
}
export function endOf(kind: Effect, step: boolean): Keyframe {
  if (kind === "slide") return step ? { transform: "translateX(0)", opacity: 1 } : { transform: "translateX(0)" };
  if (kind === "wipe") return { clipPath: "inset(0 0 0 0)" };
  if (kind === "zoom") return { transform: "scale(1)", opacity: 1 };
  return { opacity: 1 };
}

/**
 * Puts `page` into `holder` with its effect. The real page is there at once, the effect plays above it and removes itself:
 * nothing can stay half displayed. Turning pages fast never waits: an effect still running is dropped, and that page change
 * is immediate. Going back plays the effect the other way round.
 */
export function showPage(holder: HTMLElement, page: HTMLCanvasElement | null, move: Move) {
  const now = holder.firstElementChild as HTMLCanvasElement | null;
  if (now === page && page) return;
  const busy = holder.childElementCount > 1;
  if (!page) return holder.replaceChildren();
  const plays = move.effect !== "none" && now && !busy && now.width > 0 && now.height > 0 && page.width > 0
    && Math.abs(now.width / now.height - page.width / page.height) < 0.01;
  if (!plays) return holder.replaceChildren(page);
  const areas = move.step ? compare(now, page) : [WHOLE];
  const box = document.createElement("div"), k = Math.min(holder.clientWidth / page.width, holder.clientHeight / page.height);
  const w = page.width * k, h = page.height * k;
  box.style.cssText = `position:absolute;overflow:hidden;pointer-events:none;left:${(holder.clientWidth - w) / 2}px;top:${(holder.clientHeight - h) / 2}px;width:${w}px;height:${h}px`;
  const moving = areas.map((r) => {
    if (move.back) { const old = cut(now, r); box.append(old); return old; }
    const fresh = cut(page, r);
    box.append(cut(now, r), fresh);
    return fresh;
  });
  if (!moving.length) return holder.replaceChildren(page);
  holder.replaceChildren(page, box);
  const start = startOf(move.effect, move.step), end = endOf(move.effect, move.step);
  const runs = moving.map((el) => el.animate(move.back ? [end, start] : [start, end], { duration: MS[move.effect], easing: "ease-in-out", fill: "both" }));
  const clear = () => box.remove();
  runs[0]!.onfinish = clear;
  runs[0]!.oncancel = clear;
  setTimeout(clear, MS[move.effect] + 300); // overloaded computer: the old page never stays in front
}
