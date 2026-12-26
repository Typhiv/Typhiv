// "Text box" window: settings → simple Typst code, one line per setting with its plain name, easy to edit by hand.
import { t } from "../i18n";

export interface TextBox {
  text: string; size: number; color: string;
  /** Placed at a precise spot (x, y in cm from the top left corner of the text), otherwise in the flow. */
  placed: boolean; x: number; y: number;
  width: number; /** `null`: according to the text. */ height: number | null;
  /** `null`: no background, no border. */
  fill: string | null; border: string | null; thick: number; radius: number; inset: number;
}

export const TEXT_BOX: TextBox = { text: "", size: 12, color: "#222222", placed: true, x: 2, y: 2, width: 7, height: null, fill: "#fff3bf", border: "#e0a800", thick: 1, radius: 4, inset: 10 };

/** Number written for Typst: decimal point, never "NaN", within reasonable bounds. */
const num = (n: number, min: number, max: number) => String(+Math.min(max, Math.max(min, Number.isFinite(n) ? n : min)).toFixed(2));
const color = (c: string) => `rgb("${/^#[0-9a-f]{6}$/i.test(c) ? c : "#222222"}")`;

export function textBoxCode(b: TextBox): string {
  const block = [
    ["width", `${num(b.width, 0.5, 200)}cm`, t("largeur")],
    ["height", b.height === null ? "auto" : `${num(b.height, 0.3, 200)}cm`, t("hauteur (auto : selon le texte)")],
    ["fill", b.fill ? color(b.fill) : "none", t("couleur de fond")],
    ["stroke", b.border ? `${num(b.thick, 0.1, 50)}pt + ${color(b.border)}` : "none", t("bordure")],
    ["radius", `${num(b.radius, 0, 200)}pt`, t("coins arrondis")],
    ["inset", `${num(b.inset, 0, 200)}pt`, t("espace autour du texte")],
  ].map(([k, v, c]) => `  ${k}: ${v}, // ${c}`);
  const lines = (b.text.trim() || t("Votre texte")).split(/\r?\n/).map((l) => (l ? "  " + l : l));
  const body = [`  #set text(size: ${num(b.size, 1, 500)}pt, fill: ${color(b.color)}) // ${t("taille et couleur du texte")}`, ...lines];
  const inner = ["block(", ...block, ")[", ...body, "]"];
  if (!b.placed) return "#" + inner.join("\n");
  return ["#place(top + left,", `  dx: ${num(b.x, -200, 200)}cm, // ${t("vers la droite")}`, `  dy: ${num(b.y, -200, 200)}cm, // ${t("vers le bas")}`, ...inner.map((l) => (l ? "  " + l : l)), ")"].join("\n");
}

/** Text inserted between `before` and `after` (what is on the cursor's line): always on its own lines. */
export const textBoxInsert = (code: string, before: string, after: string) => (before.trim() ? "\n\n" : "") + code + (after.trim() ? "\n\n" : "\n");
