// Presenter screen: place of the areas (slide shown, next one, notes), kept from one time to the next,
// and finger swipe to change slide. Rules without side effects, tested alone.

/** `cur`: share of the width for the slide shown (the rest: the next one); `top`: share of the height for the slides (the rest: the notes). */
export interface Split { cur: number; top: number }
export const DEFAULT_SPLIT: Split = { cur: 0.6, top: 0.68 };
const KEY = "typhiv-presentateur-zones";

const clamp = (x: number, a: number, b: number) => (Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : (a + b) / 2);
/** Never an area reduced to nothing: each keeps at least 15 % (the notes, 12 %). */
export const clampSplit = (s: Split): Split => ({ cur: clamp(s.cur, 0.15, 0.85), top: clamp(s.top, 0.2, 0.88) });

export function readSplit(): Split {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Split> | null;
    return v && typeof v.cur === "number" && typeof v.top === "number" ? clampSplit({ cur: v.cur, top: v.top }) : DEFAULT_SPLIT;
  } catch {
    return DEFAULT_SPLIT;
  }
}
export function saveSplit(s: Split) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}

/**
 * Finger swipe: 1 = next slide (finger to the left), -1 = previous, null = not a swipe
 * (too short, too slow, or mostly vertical: one is scrolling, not changing slide).
 */
export function swipeDir(dx: number, dy: number, ms: number): 1 | -1 | null {
  if (Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(dy) || ms > 800) return null;
  return dx < 0 ? 1 : -1;
}
