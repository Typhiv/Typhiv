// Mail merge: rules without side effects (name of a row, empty cells), and what the preview must show.
import type { DataTable } from "../api";

/** Projects whose preview shows a row of the table instead of the "…" fields (read by the compilation). */
export const mergeView = new Map<string, { file: string; sheet: string | null; row: number }>();

export const field = (column: string) => `«${column}»`;

/** What designates a row on screen: its first two text cells ("Léa Dupont"). */
export function rowName(table: DataTable, row: number): string {
  const cells = (table.rows[row] ?? []).filter((c) => c.text.trim() && c.number === null).slice(0, 2).map((c) => c.text.trim());
  return cells.join(" ") || table.rows[row]?.find((c) => c.text.trim())?.text.trim() || String(row + 1);
}

/** Suggested file name: the first two text columns. */
export function defaultPattern(table: DataTable, doc: string): string {
  const cols = table.columns.filter((_, c) => table.rows.some((r) => r[c]!.text.trim()) && table.rows.every((r) => r[c]!.number === null)).slice(0, 2);
  return [doc, (cols.length ? cols : table.columns.slice(0, 1)).map(field).join(" ")].join(" - ");
}

/** Rows where a used column is empty: the place will stay empty in their PDF. */
export function emptyCells(table: DataTable, used: string[], rows: number[]): { column: string; rows: number[] }[] {
  return used.map((column) => {
    const c = table.columns.indexOf(column);
    return { column, rows: c < 0 ? [] : rows.filter((r) => !table.rows[r]?.[c]?.text.trim()) };
  }).filter((x) => x.rows.length);
}
