// Changes suggested by the AI: blocks
//   <<<<<<< path/of/the/file.typ
//   current passage
//   =======
//   new passage
//   >>>>>>>
// Nothing is applied without the user's agreement (Accept / Reject, or all at once).

export interface AiEdit {
  file: string; search: string; replace: string;
  /** Why the AI suggests this change (the sentence written right before its block), if it said so. */
  why?: string;
}
/** todo: pending; ok: accepted; no: rejected; missing / ambiguous: passage not found or present several times. */
/** undone: accepted, then undone with "Undo". */
export type EditState = "todo" | "ok" | "no" | "missing" | "ambiguous" | "undone";

const BLOCK = /^<{7}[ \t]*([^\n]*?)[ \t]*\r?\n([\s\S]*?)^={7}[ \t]*\r?\n([\s\S]*?)^>{7}[^\n]*$/gm;

/** Does the name designate a Git history folder? Windows ignores case and trailing dots or spaces. */
const isGitDir = (part: string) => part.replace(/[. ]+$/, "").toLowerCase() === ".git";

/**
 * Path suggested by the AI → path in the project, or null if it leaves the project or targets a Git history. A `.git` is
 * refused at any level (a subfolder may itself be a repository, for example a cloned template). Colons
 * are refused: on Windows they designate a drive ("c:") or a hidden stream of a file ("a.typ:x").
 */
export function cleanPath(raw: string): string | null {
  const p = raw.trim().replace(/^[`"'*]+|[`"'*]+$/g, "").replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  if (!p || p.startsWith("/") || p.includes(":")) return null;
  const parts = p.split("/");
  if (parts.some((x) => x === ".." || x === "" || x === "." || isGitDir(x))) return null;
  return p;
}

const dropLastNewline = (s: string) => s.replace(/\r?\n$/, "");

const WHY = /^\s*(?:[-*]\s+)?(?:\*\*|__)?(?:pourquoi|raison|why|reason|warum|grund)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*/i;

/**
 * The "why" of a block: the last paragraph written right before it (preferably "Why: …"). An introductory
 * sentence ("Here are the changes:") is not one. Also returns the remaining text, without that paragraph;
 * a ``` line right before the block (the AI sometimes surrounds its blocks with ```) is left in place.
 */
function takeWhy(before: string): { rest: string; why?: string } {
  const fence = /(\r?\n[ \t]*```[\w-]*[ \t]*)?\s*$/.exec(before)!;
  const core = before.slice(0, fence.index);
  // Start of the last paragraph: after the last empty line or the last ``` line (end of the previous block).
  let start = 0;
  for (const m of core.matchAll(/\r?\n[ \t]*\r?\n|^[ \t]*```[^\n]*$/gm)) start = m.index! + m[0].length;
  const last = core.slice(start).trim();
  if (!last || last.length > 600) return { rest: before };
  const tagged = WHY.test(last);
  if (!tagged && (last.length > 300 || /[:：]$/.test(last) || /^#/.test(last))) return { rest: before };
  const why = last.replace(WHY, "").replace(/\s*\n\s*/g, " ").trim();
  if (!why) return { rest: before };
  return { rest: core.slice(0, start) + "\n" + before.slice(fence.index), why };
}

/** Splits an answer into explanatory text and suggested changes (each with its "why" if there is one). */
export function parseEdits(src: string): { text: string; edits: AiEdit[] } {
  const edits: AiEdit[] = [];
  let text = "";
  let last = 0;
  for (const m of src.matchAll(BLOCK)) {
    const [all, file, search, replace] = m as unknown as [string, string, string, string];
    const before = src.slice(last, m.index!);
    last = m.index! + all.length;
    const f = cleanPath(file);
    if (!f) { text += before + all; continue; } // path refused: the block stays displayed as is
    const { rest, why } = takeWhy(before);
    text += rest;
    edits.push({ file: f, search: dropLastNewline(search), replace: dropLastNewline(replace), ...(why ? { why } : {}) });
  }
  text += src.slice(last);
  // ``` blocks left empty (the AI surrounded its changes with ```), extra empty lines.
  const clean = text.replace(/^[ \t]*```[\w-]*[ \t]*\r?\n(?:[ \t]*\r?\n)*[ \t]*```[ \t]*$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text: clean, edits };
}

/** Added by the engine at the end of an answer cut by the service (same text as `CUT_MARK` in ai.rs). */
export const CUT_MARK = "[[typhive:reponse-coupee]]";

/** Answer without the "cut" mark or the unfinished block (it is not valid), and was it cut? */
export function takeCut(reply: string): { text: string; cut: boolean } {
  const at = reply.lastIndexOf(CUT_MARK);
  if (at < 0 || reply.slice(at + CUT_MARK.length).trim()) return { text: reply, cut: false };
  const body = reply.slice(0, at).trimEnd();
  let open = -1;
  for (const m of body.matchAll(/^(<{7}|>{7})/gm)) open = m[1]![0] === "<" ? m.index! : -1;
  return { text: (open < 0 ? body : takeWhy(body.slice(0, open)).rest).trim(), cut: true };
}

/**
 * Line compared "by eye", as an AI copies it: spaces (even non-breaking) reduced to a single one, spaces around « » ignored,
 * typographic apostrophes and quotes treated as straight ones, "…" as "...".
 */
export const looseLine = (l: string) => l
  .replace(/[\u00a0\u202f\u2007\u2009\t ]+/g, " ")
  .replace(/«\s*/g, "«").replace(/\s*»/g, "»")
  .replace(/[’‘ʼ]/g, "'").replace(/[“”„]/g, '"').replace(/…/g, "...")
  .trim();

/**
 * Where the passage `search` is in `text`, from the strictest to the most tolerant: exact; then line by line without the
 * spaces at line edges; then "by eye" (see `looseLine`) ignoring empty lines. Only a unique place is accepted.
 */
export function locate(text: string, search: string): { from: number; to: number } | "missing" | "ambiguous" {
  if (!search.trim()) return "missing";
  const first = text.indexOf(search);
  if (first >= 0) return text.indexOf(search, first + 1) >= 0 ? "ambiguous" : { from: first, to: first + search.length };
  const want = search.replace(/\r/g, "").split("\n").map((l) => l.trim());
  while (want.length && !want[want.length - 1]) want.pop();
  while (want.length && !want[0]) want.shift();
  if (!want.length) return "missing";
  const lines: { start: number; end: number; t: string }[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    lines.push({ start: pos, end: pos + raw.replace(/\r$/, "").length, t: raw.trim() });
    pos += raw.length + 1;
  }
  const hits: number[] = [];
  for (let i = 0; i + want.length <= lines.length; i++) {
    if (want.every((w, k) => lines[i + k]!.t === w)) hits.push(i);
  }
  if (hits.length > 1) return "ambiguous";
  if (hits.length === 1) {
    const i = hits[0]!;
    return { from: lines[i]!.start, to: lines[i + want.length - 1]!.end };
  }
  // Last attempt: the AI changed spaces, quotes or empty lines while copying.
  const loose = want.map(looseLine).filter(Boolean);
  const full = lines.filter((l) => l.t).map((l) => ({ ...l, t: looseLine(l.t) }));
  const near: number[] = [];
  for (let i = 0; i + loose.length <= full.length; i++) {
    if (loose.every((w, k) => full[i + k]!.t === w)) near.push(i);
  }
  if (near.length === 0) return "missing";
  if (near.length > 1) return "ambiguous";
  const i = near[0]!;
  return { from: full[i]!.start, to: full[i + loose.length - 1]!.end };
}

/**
 * Project path closest to the one given by the AI, when the latter does not exist (the AI sometimes guesses the folder):
 * same name except for case, then same file name in another folder if there is only one. Otherwise unchanged.
 */
export function matchPath(file: string, files: string[]): string {
  if (files.includes(file)) return file;
  const low = file.toLowerCase();
  const same = files.filter((f) => f.toLowerCase() === low);
  if (same.length === 1) return same[0]!;
  const base = low.split("/").pop()!;
  const byName = files.filter((f) => f.toLowerCase().split("/").pop() === base);
  return byName.length === 1 ? byName[0]! : file;
}

/**
 * File targeted by a CREATION (empty first part): only the same path, except for case (Windows makes no difference).
 * A file of the same name in another folder is not the one the AI wants to create.
 */
export function samePath(file: string, files: string[]): string {
  if (files.includes(file)) return file;
  const same = files.filter((f) => f.toLowerCase() === file.toLowerCase());
  return same.length === 1 ? same[0]! : file;
}

const appendAt = (text: string, add: string) => ({ from: text.length, to: text.length, insert: (text === "" || text.endsWith("\n") ? "" : "\n") + add });

/**
 * Where to place a change in a text. Empty first part: added at the end. A deletion whose passage is
 * not found stays "not found": a text the AI wanted to remove is never written into the file. (Blocks filled
 * backwards by some models are rewritten as additions before display, by `correctEdits`.)
 */
export function placeEdit(text: string, e: AiEdit): { from: number; to: number; insert: string } | "missing" | "ambiguous" {
  if (!e.search.trim()) return appendAt(text, e.replace);
  const r = locate(text, e.search);
  if (typeof r === "string") return r;
  return { from: r.from, to: r.to, insert: e.replace };
}

/** Useful text of a change (to copy or insert by hand): the new passage, or the only passage given. */
export const usefulText = (e: AiEdit) => (e.replace.trim() ? e.replace : e.search);

/** Applies a change to a text (null: the file does not exist yet). */
export function applyEdit(text: string | null, e: AiEdit): { ok: true; text: string; from: number; to: number } | { ok: false; reason: "missing" | "ambiguous" } {
  if (text === null) return e.search.trim() ? { ok: false, reason: "missing" } : { ok: true, text: e.replace, from: 0, to: 0 };
  // Empty first part on an existing file: added at the end.
  const r = placeEdit(text, e);
  if (typeof r === "string") return { ok: false, reason: r };
  return { ok: true, text: text.slice(0, r.from) + r.insert + text.slice(r.to), from: r.from, to: r.to };
}

/** Summary of changes: files touched, lines added and removed. */
export function editStat(edits: AiEdit[]): { files: number; add: number; del: number } {
  const lines = edits.flatMap(editLines);
  return { files: new Set(edits.map((e) => e.file)).size, add: lines.filter((l) => l.kind === "add").length, del: lines.filter((l) => l.kind === "del").length };
}

/** Lines to display for a change: removed (−) then added (+), without the identical lines around. */
export function editLines(e: AiEdit): { kind: "del" | "add" | "same"; text: string }[] {
  const a = e.search ? e.search.split("\n") : [];
  const b = e.replace ? e.replace.split("\n") : [];
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out: { kind: "del" | "add" | "same"; text: string }[] = [];
  if (s > 0) out.push({ kind: "same", text: a[s - 1]! });
  for (const l of a.slice(s, ea)) out.push({ kind: "del", text: l });
  for (const l of b.slice(s, eb)) out.push({ kind: "add", text: l });
  if (ea < a.length) out.push({ kind: "same", text: a[ea]! });
  return out;
}

/** A change that could not be placed (passage absent or present several times). */
export interface FailedEdit { file: string; search: string; state: "missing" | "ambiguous" | "inverted" }

type Tr = (s: string, vars?: Record<string, string>) => string;
const fill: Tr = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/**
 * Question sent back to the AI so that it redoes its failed changes (like an agent correcting itself).
 * The AI receives the CURRENT content of the files again with the question: it can copy the right passage.
 */
export function fixQuestion(failed: FailedEdit[], tr: Tr = fill): string {
  const lines = failed.map((f) => {
    const first = f.search.split("\n").map((l) => l.trim()).find((l) => l) ?? "";
    const quote = first.length > 80 ? first.slice(0, 79) + "…" : first;
    if (f.state === "inverted") return "- " + tr("{file} : « {quote} » n'est pas dans ce fichier, mais ton nouveau texte y est déjà. Si tu as mis les deux parties à l'envers, remets le texte ACTUEL en haut et ta version en bas ; si la faute n'existe pas, ne propose rien pour ce passage.", { file: f.file, quote });
    return "- " + tr(f.state === "missing"
      ? "{file} : le passage « {quote} » n'existe pas dans ce fichier."
      : "{file} : le passage « {quote} » se trouve plusieurs fois dans ce fichier.", { file: f.file, quote });
  });
  return [
    tr("Ces modifications n'ont pas pu être appliquées :"),
    ...lines,
    tr("Relis le contenu actuel de ces fichiers et refais seulement ces modifications, en recopiant exactement un passage qui existe une seule fois. N'invente pas de texte."),
  ].join("\n");
}

/**
 * Where to show a change in the current text of the file: the new passage if it was accepted,
 * otherwise the old one. If that passage is no longer there (or is there several times), its other version;
 * otherwise null.
 */
export function showAt(text: string, e: AiEdit, accepted: boolean): number | null {
  const tries = accepted ? [e.replace, e.search] : [e.search, e.replace];
  for (const s of tries) {
    if (!s.trim()) continue;
    const r = locate(text, s);
    if (typeof r !== "string") return r.from;
  }
  return null;
}

// ───────────────────────── recovery of changes misplaced by the AI ─────────────────────────

/** Distance between two texts (number of characters to change), computed on two rows of memory only. */
function distance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

/**
 * Useless correction: the passage "to correct" is nowhere, but the suggested text is already in the file (the AI made up
 * a mistake, or put the current text in place of the new one). A mere shortening of the quoted passage does not count.
 */
export function alreadyThere(text: string, e: AiEdit): boolean {
  const neu = looseLine(e.replace), old = looseLine(e.search);
  if (neu.length < 12 || !old) return false;
  if (neu === old) return true;
  return locate(text, e.search) === "missing" && !old.includes(neu) && locate(text, e.replace) !== "missing";
}

/**
 * The top text is not found and the bottom one is already in the file: did the AI put them BACKWARDS ("swapped":
 * a real change, to turn the right way round), or make up a mistake ("useless")? Its "Why" sentence often says so:
 * "correct "old" to "new"". Otherwise "unsure": we do not guess. null: none of this.
 */
export function upsideDown(text: string, e: AiEdit): "swapped" | "useless" | "unsure" | null {
  if (!alreadyThere(text, e)) return null;
  const old = looseLine(e.search), neu = looseLine(e.replace);
  if (old === neu) return "useless";
  const quoted = [...looseLine(e.why ?? "").matchAll(/«([^»]+)»|"([^"]+)"|`([^`]+)`/g)].map((m) => (m[1] ?? m[2] ?? m[3])!.trim()).filter(Boolean);
  // Whole word: "se trouve" is also the start of "se trouvent".
  const has = (s: string, w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(s);
  const side = quoted.map((w) => (has(old, w) && !has(neu, w) ? "top" : has(neu, w) && !has(old, w) ? "bottom" : "")).filter(Boolean);
  if (side[0] === "top" && side[1] === "bottom") return "useless";
  if (side[0] === "bottom" && side[1] === "top") return "swapped";
  return "unsure";
}

/**
 * "Old / new" blocks taking a file from `before` to `after`: one per group of changed lines (they stay
 * in place: Typhiv's fixes almost never add a line), each long enough to exist only once.
 */
export function changeBlocks(file: string, before: string, after: string, why: string): string {
  const a = before.split("\n"), b = after.split("\n");
  const groups: [number, number, number, number][] = [];
  if (a.length === b.length) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { const g = groups.at(-1); if (g && i - g[1] <= 1) g[1] = g[3] = i + 1; else groups.push([i, i + 1, i, i + 1]); }
  } else {
    let s = 0, e = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    // One more line: a pure addition would have nothing to replace.
    if (s + e >= a.length) { if (s) s--; else e--; }
    groups.push([s, a.length - e, s, b.length - e]);
  }
  return groups.map(([s, e, s2, e2]) => {
    const once = () => { const x = a.slice(s, e).join("\n"); const i = before.indexOf(x); return !!x.trim() && before.indexOf(x, i + 1) < 0; };
    while (!once() && (s > 0 || e < a.length)) { if (s > 0) { s--; s2--; } else { e++; e2++; } }
    return `Pourquoi : ${why}\n<<<<<<< ${file}\n${a.slice(s, e).join("\n")}\n=======\n${b.slice(s2, e2).join("\n")}\n>>>>>>>`;
  }).join("\n\n");
}

/** Sentences of a line, with their position. */
function sentences(line: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let at = 0;
  for (const m of line.matchAll(/[.!?…][»")\]]*\s+/g)) { out.push({ from: at, to: m.index! + m[0].trimEnd().length }); at = m.index! + m[0].length; }
  if (at < line.length) out.push({ from: at, to: line.trimEnd().length });
  return out;
}

/** Similarity from 0 (nothing in common) to 1 (identical). */
export const similarity = (a: string, b: string) => (a || b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 1);

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));

/**
 * Passage very similar to \`search\` (the AI copied it wrongly: a rewritten formula, a changed word, one line more or
 * less). Cautious: at least 80 % similarity is required, and clearly more than any other place of the file.
 */
export function fuzzyLocate(text: string, search: string): { from: number; to: number } | null {
  const r = fuzzy(text, search);
  return r && !r.rival ? { from: r.from, to: r.to } : null;
}

/** The most similar passage; `rival`: another place is almost as similar (we do not guess which). */
function fuzzy(text: string, search: string): { from: number; to: number; rival: boolean } | null {
  const want = search.replace(/\r/g, "").split("\n").map(looseLine).filter(Boolean);
  const target = want.join("\n");
  if (!want.length || want.length > 40 || target.length > 4000 || target.length < 12) return null;
  const lines: { start: number; end: number; t: string }[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    const t = looseLine(raw);
    if (t) lines.push({ start: pos, end: pos + raw.replace(/\r$/, "").length, t });
    pos += raw.length + 1;
  }
  const wantWords = words(target);
  // 1. Quick sort by common words, 2. real character-by-character similarity on the best candidates.
  const cands: { i: number; n: number; quick: number }[] = [];
  for (const n of [want.length, want.length - 1, want.length + 1]) {
    if (n < 1) continue;
    for (let i = 0; i + n <= lines.length; i++) {
      const w = words(lines.slice(i, i + n).map((l) => l.t).join("\n"));
      let common = 0;
      for (const x of w) if (wantWords.has(x)) common++;
      const union = w.size + wantWords.size - common;
      cands.push({ i, n, quick: union ? common / union : 0 });
    }
  }
  cands.sort((a, b) => b.quick - a.quick);
  const scored = cands.slice(0, 6).map((c) => ({ ...c, sim: similarity(target, lines.slice(c.i, c.i + c.n).map((l) => l.t).join("\n")) }));
  scored.sort((a, b) => b.sim - a.sim);
  const best = scored[0];
  // A Typst line is often a whole paragraph: the AI only quotes a sentence or two of it.
  const part = want.length === 1 ? fuzzySentence(text, lines, want[0]!) : null;
  if (part && part.sim > (best?.sim ?? 0)) return { from: part.from, to: part.to, rival: part.rival };
  if (!best || best.sim < 0.8) return null;
  // Another place almost as similar (and not overlapping the first): we do not guess.
  const rival = scored.find((c) => c !== best && (c.i + c.n <= best.i || c.i >= best.i + best.n));
  return { from: lines[best.i]!.start, to: lines[best.i + best.n - 1]!.end, rival: !!rival && rival.sim > best.sim - 0.1 };
}

/**
 * Place of the file that speaks most of the same thing as `search`: given back as is to the AI when it copied a passage wrongly, so
 * that it copies it without reading the file again. Only a help for the AI: nothing is ever replaced based on this result.
 */
export function closest(text: string, search: string): string | null {
  const want = words(search), lines = text.replace(/\r/g, "").split("\n");
  const n = Math.min(search.trim().split("\n").length, 30);
  if (want.size < 2) return null;
  const sets = lines.map(words);
  let best = 0, at = 0;
  for (let i = 0; i < lines.length; i++) {
    const w = new Set(sets.slice(i, i + n).flatMap((s) => [...s]));
    let common = 0;
    for (const x of want) if (w.has(x)) common++;
    const score = common / Math.max(1, want.size + w.size - common) + common / want.size;
    if (score > best) { best = score; at = i; }
  }
  if (best < 0.5) return null;
  const s = lines.slice(Math.max(0, at - 1), at + n + 1).join("\n");
  return s.length <= 3000 ? s : null;
}

const REMOVAL = /supprim|suppression|enl[eè]v|retir|effac|en trop|inutile|superflu|redondan|doublon|en double|répét|\bdelet|\bremov|redundan|duplicat|unnecessary|lösch|entfern|überflüssig|doppelt/i;

/**
 * Block without new text whose passage is not found: did the AI want to DELETE a passage (copied wrongly, or already gone),
 * rather than add a text put on the wrong side? Yes if its reason says so, if a passage of the file resembles it, or if at least
 * half of these lines are already there.
 */
export function isLostRemoval(text: string, e: AiEdit): boolean {
  if (REMOVAL.test(e.why ?? "") || fuzzy(text, e.search)) return true;
  const here = new Set(text.split("\n").map(looseLine));
  const want = e.search.split("\n").map(looseLine).filter(Boolean);
  const size = (l: string[]) => l.reduce((n, x) => n + x.length, 0);
  return size(want.filter((l) => here.has(l))) * 2 >= size(want);
}

/** Same search inside lines: one or several consecutive sentences (at least 85 % similarity). */
function fuzzySentence(text: string, lines: { start: number; end: number }[], want: string): { from: number; to: number; sim: number; rival: boolean } | null {
  const n = sentences(want).length;
  const wantWords = words(want);
  const cands: { from: number; to: number; quick: number }[] = [];
  for (const l of lines) {
    const parts = sentences(text.slice(l.start, l.end));
    for (let i = 0; i + n <= parts.length; i++) {
      const from = l.start + parts[i]!.from, to = l.start + parts[i + n - 1]!.to;
      const w = words(text.slice(from, to));
      let common = 0;
      for (const x of w) if (wantWords.has(x)) common++;
      cands.push({ from, to, quick: common / Math.max(1, w.size + wantWords.size - common) });
    }
  }
  cands.sort((a, b) => b.quick - a.quick);
  const scored = cands.slice(0, 6).map((c) => ({ ...c, sim: similarity(want, looseLine(text.slice(c.from, c.to))) })).sort((a, b) => b.sim - a.sim);
  const best = scored[0];
  if (!best || best.sim < 0.85) return null;
  return { ...best, rival: scored.some((c) => c !== best && (c.to <= best.from || c.from >= best.to) && c.sim > best.sim - 0.1) };
}

/** AI answer where change block no. \`index\` targets another file and/or quotes another current passage. */
export function rewriteEdit(src: string, index: number, patch: { file?: string; search?: string; replace?: string }): string {
  let n = -1;
  return src.replace(BLOCK, (all, file: string, search: string, replace: string) => {
    if (!cleanPath(file)) return all;
    n++;
    if (n !== index) return all;
    const s = patch.search === undefined ? search : patch.search ? patch.search + "\n" : "";
    const r = patch.replace === undefined ? replace : patch.replace ? patch.replace + "\n" : "";
    return `<<<<<<< ${patch.file ?? file}\n${s}=======\n${r}>>>>>>>`;
  });
}

/** AI answer without some of its changes (block and "Pourquoi : …" removed). */
export function removeEdits(src: string, indexes: number[]): string {
  let out = "", last = 0, n = -1;
  for (const m of src.matchAll(BLOCK)) {
    const before = src.slice(last, m.index!);
    last = m.index! + m[0].length;
    if (cleanPath(m[1]!)) n++;
    out += cleanPath(m[1]!) && indexes.includes(n) ? takeWhy(before).rest : before + m[0];
  }
  return (out + src.slice(last)).replace(/\n{3,}/g, "\n\n").trim();
}

/** What Typhiv corrected in an answer: change moved to the right file, or passage found approximately. */
export interface EditFix { edit: number; kind: "moved" | "approx" | "reversed" | "swapped"; from?: string }

/**
 * Corrects an AI answer before displaying it, when it is certain:
 * - passage absent from the named file, but present exactly once in ONE other file of the project (the AI thought it had to change
 *   the open file): the change targets that file;
 * - passage copied wrongly but very similar to a single place of the file: the real text replaces the copy (the red part
 *   then shows exactly what will be replaced, to be checked before accepting).
 * - "backwards" block (new text above =======, nothing below, and nothing like it in the file): rewritten as an
 *   addition at the end of the file, so that the panel shows it in green, like the editor, instead of striking it through in red. A
 *   deletion copied wrongly is not one (see `isLostRemoval`): it stays "not found", and the AI can redo it.
 * Otherwise, nothing changes (the change will be marked "not found").
 */
export async function correctEdits(content: string, files: string[], read: (file: string) => Promise<string | null>): Promise<{ content: string; fixes: EditFix[] }> {
  const cache = new Map<string, Promise<string | null>>();
  const get = (f: string) => { if (!cache.has(f)) cache.set(f, read(f).catch(() => null)); return cache.get(f)!; };
  const ext = (f: string) => f.toLowerCase().split(".").pop() ?? "";
  const fixes: EditFix[] = [];
  let out = content;
  const edits = parseEdits(content).edits;
  for (const [i, raw] of edits.entries()) {
    if (!raw.search.trim()) continue;
    const e = { ...raw, file: matchPath(raw.file, files) };
    const text = files.includes(e.file) ? await get(e.file) : null;
    // Found (even several times) in the named file: nothing to recover.
    if (text !== null && locate(text, e.search) !== "missing") continue;
    // The suggested text is already in place: nothing to recover (and certainly not "approximately").
    if (text !== null && alreadyThere(text, e)) {
      if (upsideDown(text, e) === "swapped") {
        out = rewriteEdit(out, i, { file: e.file, search: e.replace, replace: e.search });
        fixes.push({ edit: i, kind: "swapped" });
      }
      continue;
    }
    const others: string[] = [];
    for (const f of files) {
      if (f === e.file || ext(f) !== ext(e.file)) continue;
      const t = await get(f);
      if (t !== null && typeof locate(t, e.search) !== "string") others.push(f);
    }
    if (others.length === 1) {
      out = rewriteEdit(out, i, { file: others[0] });
      fixes.push({ edit: i, kind: "moved", from: e.file });
      continue;
    }
    // Nothing below =======: never an "approximate" match (it would delete a similar passage).
    if (!e.replace.trim()) {
      if (text !== null && !isLostRemoval(text, e)) {
        out = rewriteEdit(out, i, { file: e.file, search: "", replace: e.search });
        fixes.push({ edit: i, kind: "reversed" });
      }
      continue;
    }
    const z = text !== null ? fuzzyLocate(text, e.search) : null;
    if (z) {
      out = rewriteEdit(out, i, { file: e.file, search: text!.slice(z.from, z.to) });
      fixes.push({ edit: i, kind: "approx" });
    }
  }
  return { content: out, fixes };
}
