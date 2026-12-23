// Formules visuelles : des boutons (fraction, racine, intégrale, matrice, lettres grecques…) qui écrivent le code Typst
// à votre place. Chaque morceau est compilé par un test (math-pieces.json, tests/builders.rs).
import { t } from "../i18n";
import data from "./math-pieces.json";

export interface MathPiece { label: string; show: string; code: string }
export interface MathGroup { name: string; pieces: MathPiece[] }
export const MATH_GROUPS: MathGroup[] = data.groups;

/** Morceau avec ses mots d'exemple (« si », « sinon », « texte ») dans la langue de l'interface. */
export const localPiece = (code: string) => code.replace(/"(\p{L}+)"/gu, (_, w: string) => `"${t(w)}"`);

/** Matrice de `rows` × `cols` cases (a₁₁, a₁₂…), entre parenthèses ou crochets. */
export function matrixTypst(rows: number, cols: number, delim: "(" | "[" | "|" = "("): string {
  const r = Math.max(1, Math.min(10, Math.round(rows))), c = Math.max(1, Math.min(10, Math.round(cols)));
  const lines = Array.from({ length: r }, (_, i) => "  " + Array.from({ length: c }, (_, j) => `a_(${i + 1}${j + 1})`).join(", ") + ";");
  const opt = delim === "(" ? "" : `delim: "${delim}",\n`;
  return `mat(\n${opt ? "  " + opt : ""}${lines.join("\n")}\n)`;
}

/** Formule complète à insérer : dans le texte (`$x$`) ou centrée sur sa ligne (`$ x $`). */
export function wrapMath(code: string, block: boolean): string {
  const c = code.trim();
  if (!c) return "";
  return block ? `$ ${c} $` : `$${c}$`;
}
