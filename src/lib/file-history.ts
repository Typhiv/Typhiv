// History of a file: its Git versions and automatic backups in a single list, and taking back an
// old passage. Rules without side effects (the display is in components/FileHistory.tsx).
import type { Commit, FileVersion } from "../api";
import type { Row } from "./linediff";

export interface Version {
  key: string;
  /** Milliseconds since 1970. */
  time: number;
  source: "git" | "backup";
  /** Title of the Git version ("" for a backup). */
  title: string;
  who: string;
  /** Text already known (backup); a Git version is read when it is chosen. */
  text?: string;
}

/** Both sources together, the most recent first. */
export function versionsOf(log: Commit[], backups: FileVersion[]): Version[] {
  return [
    ...log.map((c): Version => ({ key: c.hash, time: new Date(typeof c.date === "number" ? (c.date as number) * 1000 : c.date).getTime(), source: "git", title: c.subject, who: c.author })),
    ...backups.map((b): Version => ({ key: b.id, time: b.time * 1000, source: "backup", title: "", who: "", text: b.text })),
  ].sort((a, b) => b.time - a.time);
}

/** Day of a version, counted on the calendar: 0 = today, 1 = yesterday… */
export function daysAgo(time: number, now: number): number {
  const day = (x: number) => { const d = new Date(x); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000; };
  return day(now) - day(time);
}

/** Differing passage: `at` = its first line in the comparison, `old` = the lines of the old version, `line` / `count` = today's (starting from 0). */
export interface Passage { at: number; old: string[]; line: number; count: number }

export function passages(rows: Row[]): Passage[] {
  const out: Passage[] = [];
  let next = 0, open: Passage | null = null;
  rows.forEach((r, k) => {
    if (r.kind === "same") { open = null; next++; return; }
    if (!open) out.push(open = { at: k, old: [], line: next, count: 0 });
    if (r.kind !== "add") open.old.push(r.left!);
    if (r.kind !== "del") { open.count++; next++; }
  });
  return out;
}

/** Change to make in today's text to put the old passage back. */
export function takeBack(text: string, p: Passage): { from: number; to: number; insert: string } {
  const lines = text === "" ? [] : text.split("\n");
  const start = (n: number) => lines.slice(0, n).reduce((s, l) => s + l.length + 1, 0);
  const old = p.old.join("\n");
  if (!lines.length) return { from: 0, to: 0, insert: old };
  if (p.count === 0) return p.line >= lines.length ? { from: text.length, to: text.length, insert: "\n" + old } : { from: start(p.line), to: start(p.line), insert: old + "\n" };
  const from = start(p.line), to = start(p.line + p.count) - 1; // without the final line break
  if (p.old.length) return { from, to, insert: old };
  return p.line + p.count < lines.length ? { from, to: to + 1, insert: "" } : { from: Math.max(0, from - 1), to, insert: "" };
}
