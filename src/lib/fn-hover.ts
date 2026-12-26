// Hover tooltip for functions defined in the project (`#let photo(img, legende: none) = …`):
// shows what they expect, their comment and where they are written.
import { api, type FnDef } from "../api";

/** Typst name (letters, digits, - and _) under column `col` (starting from 0) of the line. */
export function wordAt(line: string, col: number): string | null {
  const ok = (c: string | undefined) => !!c && /[\p{L}\p{N}_-]/u.test(c);
  let a = col, b = col;
  while (a > 0 && ok(line[a - 1])) a--;
  while (b < line.length && ok(line[b])) b++;
  const w = line.slice(a, b).replace(/^-+|-+$/g, "");
  return w && !/^\d/.test(w) ? w : null;
}

/** Name of a called function (`figure(`, `#image(`, `table.cell(`) under column `col`: position right after its
 *  bracket, to show all its parameters on hover. null: it is not a call. */
export function callParenAfter(line: string, col: number): number | null {
  const ok = (c: string | undefined) => !!c && /[\p{L}\p{N}_.-]/u.test(c);
  let b = col;
  if (!ok(line[b]) && !ok(line[b - 1])) return null;
  while (b < line.length && ok(line[b])) b++;
  return line[b] === "(" ? b + 1 : null;
}

/** Name of the label placed ("<fig:carte>") at this place of the line. */
export function definedLabelAt(line: string, col: number): string | null {
  for (const m of line.matchAll(/<([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)>/gu)) {
    if (col >= m.index && col <= m.index + m[0].length) return m[1]!;
  }
  return null;
}

/** Name of the label referenced ("@fig:carte") at this place of the line. */
export function labelAt(line: string, col: number): string | null {
  for (const m of line.matchAll(/@([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)/gu)) {
    if (col >= m.index && col <= m.index + m[0].length) return m[1]!.replace(/[.:]+$/, "");
  }
  return null;
}

/** The three parts of the tooltip: how to write it, what its comment says, where it is defined. */
export function fnTip(f: FnDef): { usage: string; doc: string; file: string; line: number } {
  return { usage: `#${f.name}(${f.params})`, doc: f.doc, file: f.file, line: f.line };
}

const cache = new Map<string, { at: number; fns: Promise<FnDef[]> }>();
/** Project functions, read again at most every 10 s (hovering is frequent). */
export function projectFns(root: string, unsaved: () => Record<string, string>, now = Date.now()): Promise<FnDef[]> {
  const c = cache.get(root);
  if (c && now - c.at < 10_000) return c.fns;
  const fns = api.projectFunctions(root, unsaved()).catch(() => [] as FnDef[]);
  cache.set(root, { at: now, fns });
  return fns;
}
