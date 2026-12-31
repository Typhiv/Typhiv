// File check: kinds of preview, groups, and which files may be offered for deletion.
import type { FileIssue } from "../api";

export type PreviewKind = "image" | "pdf" | "text" | "none";

const IMG = ["png", "jpg", "jpeg", "gif", "webp", "svg"];
const TXT = ["typ", "bib", "yml", "yaml", "csv", "json", "toml", "xml", "txt", "md"];

export const extOf = (p: string) => {
  const base = p.slice(Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")) + 1);
  return base.includes(".") ? base.slice(base.lastIndexOf(".") + 1).toLowerCase() : "";
};

export function previewKind(path: string): PreviewKind {
  const e = extOf(path);
  return IMG.includes(e) ? "image" : e === "pdf" ? "pdf" : TXT.includes(e) ? "text" : "none";
}

/** First lines of a text, for the preview of a .typ or data file. */
export function firstLines(text: string, n = 30, maxChars = 2400) {
  const lines = text.split(/\r?\n/);
  let out = lines.slice(0, n).join("\n");
  const cut = lines.length > n || out.length > maxChars;
  if (out.length > maxChars) out = out.slice(0, maxChars);
  return { text: out, cut };
}

export interface Groups { broken: FileIssue[]; mentioned: FileIssue[]; unused: FileIssue[] }

export function groupIssues(issues: FileIssue[] | null): Groups {
  const of = (k: FileIssue["kind"]) => (issues ?? []).filter((i) => i.kind === k);
  return { broken: of("broken"), mentioned: of("mentioned"), unused: of("unused") };
}

/** Files that can be offered for deletion: never the main file, never a broken reference. */
export function deletable(issues: FileIssue[], main: string | null | undefined) {
  return issues.filter((i) => i.kind !== "broken" && i.file !== main);
}

/** Initial selection: nothing is ticked in advance (deleting stays a deliberate act). */
export const emptySelection = (): Set<string> => new Set();

/** Removes from the selection what no longer exists or can no longer be deleted (after a new analysis). */
export function pruneSelection(sel: Set<string>, issues: FileIssue[], main: string | null | undefined) {
  const ok = new Set(deletable(issues, main).map((i) => i.file));
  return new Set([...sel].filter((f) => ok.has(f)));
}

export function toggleAll(sel: Set<string>, files: string[], on: boolean) {
  const n = new Set(sel);
  for (const f of files) on ? n.add(f) : n.delete(f);
  return n;
}

/** Confirmation message of the second click: announces how many "probably used" files are in the selection. */
export function mentionedInSelection(sel: Set<string>, issues: FileIssue[]) {
  return issues.filter((i) => i.kind === "mentioned" && sel.has(i.file)).length;
}

/** Splits "file:line" (the name may contain ":" on Windows: we cut at the last one). */
export function parseMention(m: string): { file: string; line: number } {
  const k = m.lastIndexOf(":");
  const n = Number(m.slice(k + 1));
  return k > 0 && Number.isInteger(n) ? { file: m.slice(0, k), line: n } : { file: m, line: 0 };
}
