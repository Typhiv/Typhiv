// Comments aimed at you: "// @momo : relis ce paragraphe". Typhiv notifies the person targeted (in their bell);
// nothing is sent to anyone and nobody knows who opened what. Rules without side effects, tested alone.
import type { CommentItem } from "../api";
import type { Directory } from "./directory";
import { pathKey } from "./pinned";

/** Setting: your other names for mentions (in addition to your GitHub logins), e.g. ["momo"]. */
export const MENTION_NAMES_PREF = "mentionNames";

/** A name: letters, digits, "-", "_", "." (as in the engine: tools.rs, parse_review). */
const NAME = "[\\p{L}\\p{N}][\\p{L}\\p{N}_.-]*";
/** "@name" in the middle of a comment, but not in an address ("marie@exemple.fr"),
 *  nor a Typst reference explained in a comment ("@ann:reference3", "@eq:..."). */
const MENTION_RE = new RegExp(`(^|[^\\p{L}\\p{N}_@.-])@(${NAME})(?![\\p{L}\\p{N}_.-]|:\\S)`, "gu");

const clean = (n: string) => n.trim().replace(/^@+/, "").replace(/[._-]+$/, "").toLowerCase();

/** People targeted by a comment: the one at the start ("// @momo : …") and those mentioned in the text ("… voir avec @lea"). */
export function mentionsIn(c: Pick<CommentItem, "author" | "message">): string[] {
  const out = new Set<string>();
  if (c.author) out.add(clean(c.author));
  for (const m of c.message.matchAll(MENTION_RE)) out.add(clean(m[2]!));
  out.delete("");
  return [...out];
}

/** Your names: those given in the setting, then your GitHub logins (all signed-in accounts), without duplicates. */
export function myNames(prefs: Record<string, unknown>, logins: string[]): string[] {
  const raw = prefs[MENTION_NAMES_PREF];
  const given = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  return [...new Set([...given, ...logins].map(clean).filter(Boolean))];
}

/** Reads what the user typed ("momo, @maurice"): list of valid names. */
export function parseNames(text: string): string[] {
  const valid = new RegExp(`^${NAME}$`, "u");
  return [...new Set(text.split(/[\s,;]+/).map((x) => x.trim().replace(/^@+/, "").replace(/[._-]+$/, "")).filter((x) => valid.test(x)))];
}

/** Is the comment aimed at you? (by your login, your real name, your nickname or one of your other names) */
export const isForMe = (c: Pick<CommentItem, "author" | "message">, dir: Pick<Directory, "find">) => mentionsIn(c).some((n) => dir.find(n)?.me);

/** The unknown name at the start of a review comment ("// @truc : …"). An unknown "@word" in the middle of the text is not
 *  offered: it is often a Typst reference ("citer avec @hei", "les citations @cle"), not a person. */
export const unknownIn = (c: Pick<CommentItem, "author" | "message">, dir: Pick<Directory, "find">) =>
  c.author && !dir.find(clean(c.author)) && clean(c.author) ? [clean(c.author)] : [];

/** Small fingerprint of a text (to recognise a comment already announced, even if it changed line). */
function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Key of a comment: project, file, text. Moved within the file: same key; modified: new announcement. */
export const mentionKey = (root: string, c: Pick<CommentItem, "file" | "raw">) => `${pathKey(root)}|${c.file}|${hash(c.raw.trim())}`;

/** Comments aimed at you and not announced yet. */
export function newMentions(root: string, items: CommentItem[], dir: Pick<Directory, "find">, seen: Set<string>): CommentItem[] {
  const keys = new Set<string>();
  return items.filter((c) => {
    if (!isForMe(c, dir)) return false;
    const k = mentionKey(root, c);
    if (seen.has(k) || keys.has(k)) return false;
    keys.add(k);
    return true;
  });
}

/** Keeps only the most recent keys (the "already announced" list does not grow endlessly). */
export const MAX_SEEN_MENTIONS = 2000;
export function rememberSeen(seen: string[], add: string[]): string[] {
  const out = [...seen.filter((k) => !add.includes(k)), ...add];
  return out.slice(Math.max(0, out.length - MAX_SEEN_MENTIONS));
}
