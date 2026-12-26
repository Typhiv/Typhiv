// Small data table for the tests (charts, mail merge).
import type { DataTable } from "../api";

const cell = (x: string | number) => (typeof x === "number" ? { text: String(x).replace(".", ","), number: x } : { text: x, number: null });
export const table = (columns: string[], ...rows: (string | number)[][]): DataTable => ({ sheets: ["F"], sheet: "F", columns, rows: rows.map((r) => r.map(cell)), cut: false });
