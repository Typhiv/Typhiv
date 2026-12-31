// "Compare in pictures" window: rules without side effects, tested alone. The comparison itself is done by the engine
// (crates/typhive-core/src/visual_diff.rs); the display is in components/VisualDiff.tsx.
import type { Backup, Commit, PageRow, VisualDiff } from "../api";

/** Something to look at: words or images changed, a page added or removed, or a precise place drawn differently (a colour). */
export const matters = (r: PageRow) => r.kind === "text" || (r.kind === "look" && r.oldAreas.length + r.newAreas.length > 0);

/** Pages displayed: those that matter, otherwise those of which only the layout moved, otherwise nothing; `all`: every one. */
export function shownRows(rows: PageRow[], all: boolean): PageRow[] {
  if (all) return rows;
  const some = rows.filter(matters);
  return some.length ? some : rows.filter((r) => r.kind !== "same");
}

export interface Counts { changed: number; added: number; removed: number; moved: number; same: number }
export function counts(rows: PageRow[]): Counts {
  const n = (f: (r: PageRow) => boolean) => rows.filter(f).length;
  return {
    added: n((r) => r.old === null), removed: n((r) => r.new === null), changed: n((r) => r.old !== null && r.new !== null && matters(r)),
    moved: n((r) => r.kind === "look" && !matters(r)), same: n((r) => r.kind === "same"),
  };
}

export interface VersionChoice { key: string; time: number; /** "" for an automatic backup */ title: string }
/** Versions that can be chosen, most recent first: Git versions, then backups made at other moments. */
export function choices(log: Commit[], backups: Backup[]): VersionChoice[] {
  return [
    ...log.map((c) => ({ key: "git:" + c.hash, time: Date.parse(c.date), title: c.subject })),
    ...backups.map((b) => ({ key: "backup:" + b.id, time: b.time * 1000, title: "" })),
  ].sort((a, b) => b.time - a.time);
}

/** Next (or previous) displayed row from the one at the top of the window; stays at the ends. */
export const nextRow = (at: number, step: 1 | -1, n: number) => Math.max(0, Math.min(n - 1, at + step));

export const identical = (d: VisualDiff) => d.rows.every((r) => r.kind === "same");
