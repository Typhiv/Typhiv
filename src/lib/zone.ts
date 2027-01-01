// Part of an Excel sheet, written as Excel does: "A5:C40", "A:C", "5:40". Same rules as `Zone` in data.rs.
/** Columns and rows, from 1, both ends included; `null`: to the edge of the sheet. */
export interface Zone { c1: number | null; c2: number | null; r1: number | null; r2: number | null }
export const WHOLE: Zone = { c1: null, c2: null, r1: null, r2: null };

/** 1 → "A", 27 → "AA". */
export function letter(n: number): string {
  let s = "";
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
/** "aa" → 27; null: not a column. */
export const columnOf = (s: string): number | null => (/^[a-z]{1,3}$/i.test(s.trim()) ? [...s.trim().toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) : null);

export function readZone(s: string | null | undefined): Zone {
  const m = /^\s*([a-z]{0,3})(\d{0,7})\s*:\s*([a-z]{0,3})(\d{0,7})\s*$/i.exec(s ?? "");
  if (!m) return WHOLE;
  const num = (x: string) => Number(x) || null;
  return tidy({ c1: columnOf(m[1]!), r1: num(m[2]!), c2: columnOf(m[3]!), r2: num(m[4]!) });
}
/** Ends given backwards are put in order. */
export function tidy(z: Zone): Zone {
  const turn = (a: number | null, b: number | null) => (a !== null && b !== null && a > b ? [b, a] : [a, b]) as [number | null, number | null];
  const [c1, c2] = turn(z.c1, z.c2), [r1, r2] = turn(z.r1, z.r2);
  return { c1, c2, r1, r2 };
}
/** null: the whole sheet. */
export function writeZone(z: Zone): string | null {
  const { c1, c2, r1, r2 } = tidy(z);
  const s = `${c1 ? letter(c1) : ""}${r1 ?? ""}:${c2 ? letter(c2) : ""}${r2 ?? ""}`;
  return s === ":" ? null : s;
}
export const inZone = (z: Zone, c: number, r: number) => c >= (z.c1 ?? 1) && c <= (z.c2 ?? Infinity) && r >= (z.r1 ?? 1) && r <= (z.r2 ?? Infinity);
