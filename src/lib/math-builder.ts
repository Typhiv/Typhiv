// Visual formulas: buttons (fraction, root, integral, matrix, Greek letters…) that write the Typst code
// for you. Each piece is compiled by a test (math-pieces.json, tests/builders.rs).
import { t } from "../i18n";
import data from "./math-pieces.json";

export interface MathPiece { label: string; show: string; code: string }
export interface MathGroup { name: string; pieces: MathPiece[] }
export const MATH_GROUPS: MathGroup[] = data.groups;

/** Piece with its sample words ("si", "sinon", "texte") in the interface language. */
export const localPiece = (code: string) => code.replace(/"(\p{L}+)"/gu, (_, w: string) => `"${t(w)}"`);

/** Matrix of `rows` × `cols` cells (a₁₁, a₁₂…), in round or square brackets. */
export function matrixTypst(rows: number, cols: number, delim: "(" | "[" | "|" = "("): string {
  const r = Math.max(1, Math.min(10, Math.round(rows))), c = Math.max(1, Math.min(10, Math.round(cols)));
  const lines = Array.from({ length: r }, (_, i) => "  " + Array.from({ length: c }, (_, j) => `a_(${i + 1}${j + 1})`).join(", ") + ";");
  const opt = delim === "(" ? "" : `delim: "${delim}",\n`;
  return `mat(\n${opt ? "  " + opt : ""}${lines.join("\n")}\n)`;
}

/** Complete formula to insert: in the text (`$x$`) or centred on its line (`$ x $`). */
export function wrapMath(code: string, block: boolean): string {
  const c = code.trim();
  if (!c) return "";
  return block ? `$ ${c} $` : `$${c}$`;
}
