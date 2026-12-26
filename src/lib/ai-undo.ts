// Undo an AI change already accepted, even later and even if the file changed elsewhere in the meantime.
// When accepting, we record what is removed, what is put in its place and a few characters around; to undo,
// we find that place again and put the old text back. If the place can no longer be recognised, nothing is touched.
import { placeEdit, type AiEdit } from "./ai-edits";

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
