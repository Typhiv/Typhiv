// Review: corrections suggested by a colleague. Where each is in today's text, and who wrote it.
// No side effects, tested alone. Storage on disk: crates/typhive-core/src/suggestions.rs.
import type { Suggestion } from "../api";
import { undoPlace } from "./ai-undo";

/** Start of the key of a review correction in the editor (the other keys are the AI's). */
export const REVIEW_PREFIX = "relecture:";
export const suggestionKey = (id: string) => REVIEW_PREFIX + id;

/** Text kept on each side of the passage. */
const AROUND = 80;
/** A shorter passage, the only one of its kind but surrounded by something else, may not be the one that was targeted. */
const SURE = 20;

export interface Passage { before: string; pre: string; post: string; line: number }

/** Passage chosen in `text`; nothing chosen: the cursor's paragraph. null if there is only blank space. */
export function passageAt(text: string, from: number, to: number): Passage | null {
  if (from === to) {
    const gap = /\n[ \t]*\n/g;
    let start = 0, end = text.length;
    for (let m = gap.exec(text); m; m = gap.exec(text)) {
      if (m.index >= from) { end = m.index; break; }
      start = m.index + m[0].length;
      gap.lastIndex = m.index + m[0].length - 1; // two empty lines in a row
    }
    [from, to] = [Math.min(start, from), Math.max(end, from)];
  }
  while (from < to && /\s/.test(text[from]!)) from++;
  while (to > from && /\s/.test(text[to - 1]!)) to--;
  if (from === to) return null;
  return { before: text.slice(from, to), pre: text.slice(Math.max(0, from - AROUND), from), post: text.slice(to, to + AROUND), line: text.slice(0, from).split("\n").length };
}

/** Where to apply the correction; "done": the text already contains it; "missing": the place changed too much, we do not guess. */
export function placeSuggestion(text: string, s: Pick<Suggestion, "before" | "after" | "pre" | "post">): { from: number; to: number; insert: string } | "missing" | "done" {
  // Same line endings as the file: Windows ones on disk, simple ones in the editor.
  const nl = text.includes("\r\n") ? "\r\n" : "\n", fit = (x: string) => x.replace(/\r?\n/g, nl);
  const [before, after, around, beyond] = [s.before, s.after, s.pre, s.post].map(fit) as [string, string, string, string];
  const pre = around.slice(-SURE), post = beyond.slice(0, SURE);
  const at = undoPlace(text, { old: after, neu: before, pre: around, post: beyond });
  if ((after.trim() || (pre + post).length >= SURE) && text.includes(pre + after + post) && !text.includes(pre + before + post)) return "done";
  if (at) return at;
  const i = text.indexOf(before);
  if (before.trim().length >= SURE && i >= 0 && text.indexOf(before, i + 1) < 0) return { from: i, to: i + before.length, insert: after };
  return "missing";
}

/** Suggested by the person using this computer? */
export const isMine = (s: Pick<Suggestion, "author" | "login">, me: { name: string; login?: string | null }) =>
  s.login && me.login ? s.login.toLowerCase() === me.login.toLowerCase() : s.author === me.name;

/** File of a correction in Git's list (its real name would mean nothing to anyone). */
export const isSuggestionFile = (path: string) => /^\.typhive\/relecture\/[^/]+\.json$/.test(path);
