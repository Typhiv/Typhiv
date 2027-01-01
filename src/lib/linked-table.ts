// Table linked to an Excel or CSV file: its text is in `donnees/`, rewritten when the file is saved (actions/follow-data.ts); the document only
// holds its look, one setting per line, easy to change by hand.
import type { DataTable } from "../api";
import { csvLine } from "./charts";
import { markup } from "./schemas";

export interface LinkedOptions { cols: number[]; caption: string; /** Background of the names, "#rrggbb"; null: none. */ color: string | null; stripes: boolean }

const text = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();
/** Cells as Excel displays them ("12,50 €"), empty rows left out. */
export function tableCsv(table: DataTable, cols: number[]): string {
  const rows = table.rows.filter((r) => cols.some((c) => r[c]!.text.trim()));
  return [cols.map((c) => table.columns[c]!), ...rows.map((r) => cols.map((c) => text(r[c]!.text)))].map(csvLine).join("\n") + "\n";
}
/** Beyond this, the table may continue on the next page. */
const LONG = 20;

export function linkedTable(table: DataTable, o: LinkedOptions, path: string, label: string): string {
  const right = o.cols.flatMap((c, i) => (table.rows.some((r) => r[c]!.number !== null) && table.rows.every((r) => r[c]!.number !== null || !r[c]!.text.trim()) ? [i] : []));
  const fill = o.color && o.stripes ? `if y == 0 { rgb("${o.color}") } else if calc.even(y) { luma(245) }` : o.color ? `if y == 0 { rgb("${o.color}") }` : o.stripes ? "if y > 0 and calc.even(y) { luma(245) }" : "";
  const code = [
    "#figure(",
    "  {",
    `    let donnees = csv("${path}")`,
    "    table(",
    "      columns: donnees.first().len(),",
    `      align: ${right.length ? `(x, y) => if x in (${right.join(", ")},) { right } else { left }` : "left"},`,
    "      stroke: 0.5pt + luma(180),",
    ...(fill ? [`      fill: (x, y) => ${fill},`] : []),
    "      table.header(..donnees.first().map(strong)),",
    "      ..donnees.slice(1).flatten(),",
    "    )",
    "  },",
    "  kind: table,",
    ...(o.caption.trim() ? [`  caption: [${markup(o.caption)}],`] : []),
    `) <${label}>`,
  ];
  return table.rows.length > LONG ? ["#[", "  #show figure: set block(breakable: true)", ...code.map((l) => "  " + l), "]"].join("\n") : code.join("\n");
}
