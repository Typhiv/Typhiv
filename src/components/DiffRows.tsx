// Rows of a two-column comparison, shared by "Compare two versions" and the history of a file.
import type { Row } from "../lib/linediff";

export type Item = { kind: "row"; row: Row; i: number } | { kind: "fold"; id: number; rows: Row[]; i: number };

/** Groups the lines: long identical areas are folded (3 lines of context kept around each change). */
export function toItems(rows: Row[], open: Set<number>): { items: Item[]; marks: { at: number; kind: Row["kind"] }[] } {
  const near = new Array<boolean>(rows.length).fill(false);
  rows.forEach((r, k) => { if (r.kind !== "same") for (let d = -3; d <= 3; d++) if (rows[k + d]) near[k + d] = true; });
  const items: Item[] = [];
  const marks: { at: number; kind: Row["kind"] }[] = [];
  let k = 0, foldId = 0;
  while (k < rows.length) {
    if (near[k] || rows[k]!.kind !== "same") {
      if (rows[k]!.kind !== "same" && (k === 0 || rows[k - 1]!.kind === "same")) marks.push({ at: items.length, kind: rows[k]!.kind });
      items.push({ kind: "row", row: rows[k]!, i: items.length }); k++;
    } else {
      let e = k; while (e < rows.length && !near[e]) e++;
      const run = rows.slice(k, e);
      const id = foldId++;
      if (run.length < 4 || open.has(id)) run.forEach((r) => items.push({ kind: "row", row: r, i: items.length }));
      else items.push({ kind: "fold", id, rows: run, i: items.length });
      k = e;
    }
  }
  return { items, marks };
}

/** Highlights, in a modified line, the part that changes (between the common start and end). */
export function Inter({ a, b, side }: { a: string; b: string; side: "l" | "r" }) {
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0; while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const t = side === "l" ? a : b;
  const mid = t.slice(s, t.length - e);
  return <>{t.slice(0, s)}{mid && <span className={side === "l" ? "rounded-sm bg-bad/40" : "rounded-sm bg-ok/40"}>{mid}</span>}{t.slice(t.length - e)}</>;
}
