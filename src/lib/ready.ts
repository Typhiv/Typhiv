// "Ready to hand in?": what is often forgotten before sending a report (to-do boxes, highlights, figures
// without a caption, a language version left empty, broken references, compilation errors).

import type { ListedSource, VideoStatus } from "../api";
import { t } from "../i18n";
import { authorLine, nameIn, titleOf, valueOf, yearOf } from "./sources";

export type ReadyKind = "error" | "source" | "todo" | "highlight" | "ref" | "caption" | "lang" | "video";
/** `source`: key of the source to correct. `video`: the video concerned ("Copy into the project" button…). */
export interface ReadyIssue { kind: ReadyKind; file: string; line: number; text: string; video?: VideoStatus; source?: string }

/** Display order and title of each group. */
export const READY_GROUPS: [ReadyKind, string][] = [
  ["error", "Erreurs de compilation"],
  ["ref", "Références introuvables"],
  ["source", "Sources à compléter"],
  ["video", "Vidéos"],
  ["todo", "Choses encore à faire"],
  ["highlight", "Passages surlignés"],
  ["caption", "Figures sans légende"],
  ["lang", "Versions de langue vides"],
];

const TODO = /#todo\b|\/\/.*\b(TODO|FIXME|À FAIRE|A FAIRE)\b/;
const HIGHLIGHT = /#(stabilo|highlight)\b/;
const EMPTY_LANG = [/==\s*"(fr|en|de|it|es)"\s*\{?\s*\[\s*\]/, /(?:^|[(,\s])(fr|en|de|it|es)\s*:\s*\[\s*\]/];

const isComment = (line: string) => line.trimStart().startsWith("//");
const short = (s: string) => { const t = s.trim(); return t.length > 120 ? t.slice(0, 120) + " …" : t; };

/** Top-level arguments of a call starting at `open` (the bracket): text between the brackets, or null. */
function callArgs(text: string, open: number): string | null {
  let depth = 0;
  let str = false;
  for (let i = open; i < text.length && i < open + 20_000; i++) {
    const c = text[i];
    if (str) {
      if (c === "\\") i++;
      else if (c === '"') str = false;
      continue;
    }
    if (c === '"') str = true;
    else if (c === "/" && text[i + 1] === "/") { const nl = text.indexOf("\n", i); if (nl < 0) return null; i = nl; }
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return null;
}

/** `caption:` at the top level of the arguments (not in a nested image, table or text). */
function hasTopLevelCaption(args: string): boolean {
  let depth = 0;
  let str = false;
  for (let i = 0; i < args.length; i++) {
    const c = args[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0 && args.startsWith("caption", i) && !/[\w-]/.test(args[i - 1] ?? " ") && /^caption\s*:/.test(args.slice(i, i + 20))) return true;
  }
  return false;
}

/** What is left to do in a .typ file. */
export function scanText(file: string, text: string): ReadyIssue[] {
  const out: ReadyIssue[] = [];
  const lines = text.split("\n");
  lines.forEach((raw, i) => {
    const line = raw.replace(/\r$/, "");
    // Definition of a function (#let todo(body) = …): not something forgotten.
    const def = /^\s*#let\s+[\w-]+\(/.test(line);
    if (!def && TODO.test(line)) out.push({ kind: "todo", file, line: i + 1, text: short(line) });
    if (!def && !isComment(line) && HIGHLIGHT.test(line)) out.push({ kind: "highlight", file, line: i + 1, text: short(line) });
    if (!isComment(line) && EMPTY_LANG.some((r) => r.test(line))) out.push({ kind: "lang", file, line: i + 1, text: short(line) });
  });
  // Figures without a caption: #figure( … ) without "caption:" at the top level.
  const re = /(^|[^\w.-])figure\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1;
    const lineNo = text.slice(0, open).split("\n").length;
    const line = lines[lineNo - 1] ?? "";
    if (isComment(line) || /^\s*#?let\s/.test(line) || /show\s+figure/.test(line)) continue;
    const args = callArgs(text, open);
    if (args !== null && !hasTopLevelCaption(args)) out.push({ kind: "caption", file, line: lineNo, text: short(line) });
  }
  return out;
}

const flat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** More than this many sources never cited (whole Zotero library): one line for all of them. */
const FEW = 8;

/**
 * Sources to complete: cited without author, title or year, web page without the day it was read, same source twice, never cited.
 * What is never cited is not printed, so its missing fields do not matter, unless `full` (`#bibliography(…, full: true)`).
 */
export function checkSources(all: ListedSource[], full = false): ReadyIssue[] {
  const out: ReadyIssue[] = [];
  const say = (s: ListedSource, text: string) => out.push({ kind: "source", file: s.file, line: s.line, text, source: s.key });
  const has = (s: ListedSource, ...names: string[]) => names.some((n) => valueOf(s, n).replace(/[{}]/g, "").trim());
  for (const s of all) {
    // "crossref": the missing fields come from another entry. A .yml file is not read whole here: nothing certain to say.
    if ((!s.uses && !full) || !s.editable || has(s, "crossref", "xdata")) continue;
    const lacks: string[] = [];
    if (!authorLine(s).trim() && !has(s, "editor", "organization", "institution", "publisher", "key")) lacks.push(t("l'auteur"));
    if (!titleOf(s).trim()) lacks.push(t("le titre"));
    if (!yearOf(s)) lacks.push(t("l'année"));
    if (lacks.length) say(s, t("@{key} : il manque {what}", { key: s.key, what: lacks.join(", ") }));
    if (s.kind === "online" && has(s, "url") && !has(s, "urldate")) say(s, t("@{key} : site web sans la date où vous l'avez consulté", { key: s.key }));
  }
  const seen = new Map<string, ListedSource>();
  for (const s of all) {
    const doi = valueOf(s, nameIn(s, "doi")).toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").trim(), title = flat(titleOf(s));
    const marks = [doi && `doi:${doi}`, title && `${title}|${yearOf(s)}|${flat(authorLine(s))}`].filter(Boolean);
    const twin = marks.map((m) => seen.get(m)).find((x) => x && x.key !== s.key);
    // The same key in two files is a copy of the file, not a second source of the document.
    if (twin && (s.uses || twin.uses || full)) say(s, t("@{a} et @{b} : la même source deux fois", { a: twin.key, b: s.key }));
    for (const m of marks) if (!seen.has(m)) seen.set(m, s);
  }
  const unused = full ? [] : all.filter((s) => !s.uses);
  if (unused.length > FEW) out.push({ kind: "source", file: unused[0]!.file, line: unused[0]!.line, text: t("{n} sources ne sont jamais citées : elles n'apparaîtront pas dans la bibliographie", { n: unused.length }), source: "" });
  else for (const s of unused) say(s, t("@{key} n'est jamais citée : elle n'apparaîtra pas dans la bibliographie", { key: s.key }));
  return out;
}

/** Sorts by group, then by file and line. */
export function sortIssues(list: ReadyIssue[]): ReadyIssue[] {
  const order = READY_GROUPS.map((g) => g[0]);
  return [...list].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.file.localeCompare(b.file) || a.line - b.line);
}
