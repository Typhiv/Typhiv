// Undo an AI change already accepted, even later and even if the file changed elsewhere in the meantime.
// When accepting, we record what is removed, what is put in its place and a few characters around; to undo,
// we find that place again and put the old text back. If the place can no longer be recognised, nothing is touched.
import { fuzzyLocate, placeEdit, type AiEdit } from "./ai-edits";
import { merge3 } from "./merge3";

export interface UndoInfo {
  /** Text removed / text put in its place. */
  old: string;
  neu: string;
  /** Text right before and right after (to find the place again). */
  pre: string;
  post: string;
  /** The file was created by this change. */
  created?: boolean;
}

const AROUND = 80;

/** To record right before applying `e` to `before` (null: the file does not exist yet). null if it does not apply. */
export function makeUndo(before: string | null, e: AiEdit): UndoInfo | null {
  if (before === null) return e.search.trim() ? null : { old: "", neu: e.replace, pre: "", post: "", created: true };
  const r = placeEdit(before, e);
  if (typeof r === "string") return null;
  return { old: before.slice(r.from, r.to), neu: r.insert, pre: before.slice(Math.max(0, r.from - AROUND), r.from), post: before.slice(r.to, r.to + AROUND) };
}

/** Where to put the old text back in `text`; null if the place no longer exists or is not certain. */
export function undoPlace(text: string, info: UndoInfo): { from: number; to: number; insert: string } | null {
  // The editor always works with simple line endings, even if the file on disk had Windows ones.
  const lf = (s: string) => (text.includes("\r") ? s : s.replace(/\r\n/g, "\n"));
  const u = { old: lf(info.old), neu: lf(info.neu), pre: lf(info.pre), post: lf(info.post) };
  const tries = [AROUND, 40, 20, 8].map((n) => ({ n, pre: u.pre.slice(-n), post: u.post.slice(0, n) }));
  // The text changed on one side only: the other side is enough if it is long enough. With nothing around, we do not guess:
  // the same sentence may exist elsewhere, written by the user.
  for (const [pre, post] of [[u.pre.slice(-20), ""], ["", u.post.slice(0, 20)]] as const) if ((pre + post).trim().length >= 8) tries.push({ n: 0, pre, post });
  for (const { n, pre, post } of tries) {
    const needle = pre + u.neu + post;
    // Passage deleted by the AI: without text around, nothing says where to put it back.
    if (!needle.trim() || (!u.neu.trim() && n < 20)) return null;
    const at = text.indexOf(needle);
    if (at < 0) continue;
    if (text.indexOf(needle, at + 1) >= 0) return null; // several possible places: we do not guess
    return { from: at + pre.length, to: at + pre.length + u.neu.length, insert: u.old };
  }
  return null;
}

/** `sure`: only what the AI wrote goes away, the rest is kept. Otherwise the user rewrote the same words: `now` would be lost, we ask. */
export interface UndoPlan { from: number; to: number; insert: string; sure: boolean; now: string; /** the old text is already there */ already?: boolean }

/** Only place where `s` is written, looked for with the longest piece that is still there (8 letters at least). */
function anchor(text: string, s: string, side: "end" | "start"): { from: number; to: number } | null {
  for (const n of [AROUND, 60, 40, 30, 20, 12, 8]) {
    if (n > s.length && n !== AROUND) continue;
    const piece = side === "end" ? s.slice(-n) : s.slice(0, n);
    if (piece.trim().length < 6) return null;
    const at = text.indexOf(piece);
    if (at >= 0) return text.indexOf(piece, at + 1) >= 0 ? null : { from: at, to: at + piece.length };
  }
  return null;
}

/**
 * How to undo, even if the passage was edited since (a comma, a word, another accepted change: asked by the user on 31 Dec 2026, undoing was
 * refused far too often). The passage is found by what surrounds it, or because it still looks like the AI's text; then
 * the user's edits and the return to the old text are merged. null: the place really cannot be found.
 */
export function undoPlan(text: string, info: UndoInfo): UndoPlan | null {
  const exact = undoPlace(text, info);
  if (exact) return { ...exact, sure: true, now: text.slice(exact.from, exact.to) };
  const lf = (s: string) => (text.includes("\r") ? s : s.replace(/\r\n/g, "\n"));
  const old = lf(info.old), neu = lf(info.neu), pre = lf(info.pre), post = lf(info.post);
  let from: number | null = null, to: number | null = null;
  const a = pre ? anchor(text, pre, "end") : null, b = post ? anchor(text, post, "start") : null;
  if (a && b && a.to <= b.from && b.from - a.to <= Math.max(old.length, neu.length) * 2 + 400) [from, to] = [a.to, b.from];
  // Beginning or end of the file: nothing on one side, the edge replaces it.
  else if (a && !post) [from, to] = [a.to, text.length];
  else if (b && !pre) [from, to] = [0, b.from];
  else if (neu.trim().length >= 20) {
    const near = fuzzyLocate(text, neu.trim());
    if (near) {
      const lead = neu.length - neu.trimStart().length, tail = neu.length - neu.trimEnd().length;
      const [l, r] = [neu.slice(0, lead), neu.slice(neu.length - tail)];
      from = l && text.slice(0, near.from).endsWith(l) ? near.from - l.length : near.from;
      to = r && text.slice(near.to).startsWith(r) ? near.to + r.length : near.to;
    }
  }
  if (from === null || to === null) return null;
  const now = text.slice(from, to);
  if (now === old || (now.trim() && now.trim() === old.trim())) return { from, to, insert: now, sure: true, now, already: true };
  const both = merge3(neu, now, old);
  return both !== null ? { from, to, insert: both, sure: true, now } : { from, to, insert: old, sure: false, now };
}
