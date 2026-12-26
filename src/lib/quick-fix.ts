// One-click fixes of Typst errors: computed on the computer, offline and without AI.
// Pure function: the text, the error and what is known of the project → suggestions. Nothing is ever applied on its own.
// Checked cases: quick-fix.cases.json (the "avant" error and the "après" result are compiled by the real Typst in
// crates/typhive-core/tests/quick_fix.rs).
import type { Diag } from "../api";
import { latexMathToTypst } from "./latex-math";
import { pathFrom } from "./relpath";

export interface FixEdit { from: number; to: number; insert: string }
export interface QuickFix {
  /** French sentence (translation key) and its values. */
  label: string;
  vars?: Record<string, string>;
  edits: FixEdit[];
  /** Instead of fixing directly: choose one of these files, which will replace the text of `at`. */
  pick?: { files: string[]; at: { from: number; to: number } };
}
export interface FixContext { path: string; files: string[]; labels: string[]; names: string[]; /** Labels referenced (@…) elsewhere in the project. */ cited?: string[] }

/** Typst names offered when a word is misspelt (each is checked by a test). */
export const TYPST_NAMES = [
  "align", "aqua", "bibliography", "black", "block", "blue", "box", "center", "circle", "cite", "colbreak", "columns", "counter", "curve", "datetime", "document",
  "ellipse", "emph", "enum", "figure", "footnote", "gray", "green", "grid", "heading", "highlight", "image", "left", "line", "linebreak", "link", "list", "lorem", "lower",
  "luma", "measure", "navy", "numbering", "orange", "outline", "pad", "page", "pagebreak", "par", "parbreak", "place", "polygon", "purple", "quote", "range", "raw", "rect",
  "red", "ref", "repeat", "right", "rotate", "scale", "smallcaps", "square", "stack", "state", "strike", "strong", "sub", "super", "table", "teal", "terms", "text", "top",
  "underline", "upper", "white", "yellow",
];
/** French words written instead of Typst's English word. */
const FRENCH: Record<string, string> = {
  rouge: "red", bleu: "blue", vert: "green", jaune: "yellow", noir: "black", blanc: "white", gris: "gray", violet: "purple", gauche: "left", droite: "right", centre: "center", haut: "top",
  gras: "strong", italique: "emph", titre: "heading", tableau: "table", liste: "list", lien: "link", texte: "text", citation: "quote", ligne: "line", grille: "grid", souligner: "underline",
};
const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const KINDS = [/\.(png|jpe?g|gif|webp|svg|pdf)$/i, /\.typ$/i, /\.(bib|ya?ml)$/i, /\.(csv|json|toml|xml|txt)$/i];

/** Each `$` of the document that opens or closes an equation (not `\$`, nor those of code between ` or of comments). */
export function dollars(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "`") {
      const n = /^`+/.exec(text.slice(i))![0].length;
      if (n === 2) { i++; continue; }
      const end = text.indexOf("`".repeat(n), i + n);
      i = end < 0 ? text.length : end + n - 1;
    } else if (c === "/" && text[i + 1] === "/" && text[i - 1] !== ":") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i);
      i = end < 0 ? text.length : end + 1;
    } else if (c === "$") out.push(i);
  }
  return out;
}

/** Number of letters to change to go from one word to the other. */
export function distance(a: string, b: string): number {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** The name closest to a misspelt word; `null` if nothing is similar enough. */
export function nearest(word: string, names: string[]): string | null {
  const low = word.toLowerCase();
  const same = names.find((n) => n !== word && n.toLowerCase() === low);
  if (same) return same;
  if (word.length < 3) return null;
  let best: string | null = null, score = word.length <= 4 ? 2 : 3;
  for (const n of names) {
    if (n === word || Math.abs(n.length - word.length) >= score) continue;
    const d = distance(low, n.toLowerCase());
    if (d < score) { best = n; score = d; }
  }
  return best;
}

const escapeFix = (at: number[], sign: string): QuickFix => ({ label: "Écrire {x} comme un simple signe", vars: { x: sign }, edits: at.map((from) => ({ from, to: from, insert: "\\" })) });
const insertFix = (label: string, from: number, insert: string, x: string): QuickFix => ({ label, vars: { x }, edits: [{ from, to: from, insert }] });
const replaceFix = (from: number, to: number, insert: string): QuickFix => ({ label: "Remplacer par {x}", vars: { x: insert }, edits: [{ from, to, insert }] });

/** Position of a line and column (starting from 1, the column counts characters like Typst). */
export function offsetAt(text: string, line: number, column: number): number {
  let start = 0;
  for (let l = 1; l < line; l++) {
    const n = text.indexOf("\n", start);
    if (n < 0) return text.length;
    start = n + 1;
  }
  const nl = text.indexOf("\n", start);
  const row = text.slice(start, nl < 0 ? text.length : nl);
  return start + [...row].slice(0, Math.max(0, column - 1)).join("").length;
}

/** End of the line of `pos`, without spaces (nor Windows' carriage return). */
const lineEnd = (text: string, pos: number) => {
  const nl = text.indexOf("\n", pos);
  const end = nl < 0 ? text.length : nl;
  return pos + text.slice(pos, end).trimEnd().length;
};
/** End of the paragraph of `pos`. */
const paragraphEnd = (text: string, pos: number) => {
  const m = /\r?\n[ \t]*\r?\n/.exec(text.slice(pos));
  return pos + text.slice(pos, m ? pos + m.index : text.length).trimEnd().length;
};

/** What must be added to close what opens at `open`, and where (forgotten quote included). */
function closers(text: string, open: number): { at: number; insert: string } {
  const o = text[open]!;
  // Brackets left open before, on the same line: ours must close before them.
  const before: string[] = [];
  for (const ch of text.slice(text.lastIndexOf("\n", open - 1) + 1, open)) {
    if (OPEN[ch]) before.push(OPEN[ch]!);
    else if (before.length && ch === before[before.length - 1]) before.pop();
  }
  const stack = [OPEN[o]!];
  let last = open + 1;
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i]!, top = stack[stack.length - 1]!;
    if (ch === "\\") { i++; last = i + 1; continue; }
    if (ch === "\n") {
      const rest = text.slice(i + 1);
      // Empty line, new heading or new statement at the start of a line: the element ended before.
      if (/^[ \t]*(\r?\n|$)/.test(rest) || /^(=+ |#(set|show|let|import|include|pagebreak|figure|table|image)\b)/.test(rest) || (top !== "]" && rest[0] === "#")) break;
      continue;
    }
    if (top === '"') { if (ch === '"') stack.pop(); }
    else if (ch === '"' && top !== "]") stack.push('"');
    else if (OPEN[ch]) stack.push(OPEN[ch]!);
    else if (ch === top && stack.length > 1) stack.pop();
    else if (stack.length === 1 && before.includes(ch)) return { at: last, insert: top };
    if (!/\s/.test(ch)) last = i + 1;
  }
  // "[Salut)": the final round bracket is already there, only the square bracket is missing, right before it.
  const need = stack.reverse().join("");
  let there = 0;
  while (there < need.length - 1 && text[last - 1 - there] === need[need.length - 1 - there]) there++;
  return { at: last - there, insert: need.slice(0, need.length - there) };
}

/** Possible fixes, the most likely first. Empty: nothing safe to offer. */
export function quickFixes(text: string, d: Pick<Diag, "line" | "column" | "end_line" | "end_column" | "message" | "hints">, ctx: FixContext): QuickFix[] {
  const from = offsetAt(text, d.line, d.column), to = Math.max(from, offsetAt(text, d.end_line, d.end_column));
  const at = text.slice(from, to);
  const m = d.message;
  const out: QuickFix[] = [];

  if (m === "unclosed delimiter") {
    const c = text[from] ?? "";
    if (c === "$") return unclosedDollar(text, from);
    if (OPEN[c]) { const { at: place, insert } = closers(text, from); out.push(insertFix("Ajouter {x} qui manque", place, insert, insert)); }
    if (c === "*" || c === "_") out.push(insertFix("Ajouter {x} qui manque", paragraphEnd(text, from), c, c), escapeFix([from], c));
  } else if (m === "unclosed string") {
    const end = lineEnd(text, from);
    const tail = /[)\],;]*$/.exec(text.slice(from + 1, end))![0].length;
    out.push(insertFix("Ajouter {x} qui manque", end - tail, '"', '"'));
  } else if (m === "unclosed raw text") {
    const ticks = /^`+/.exec(text.slice(from))?.[0] ?? "`";
    if (ticks.length >= 3) { const end = paragraphEnd(text, from); out.push(insertFix("Ajouter {x} qui manque", end, "\n" + ticks, ticks)); }
    else out.push(insertFix("Ajouter {x} qui manque", lineEnd(text, from), ticks, ticks), escapeFix([from], ticks));
  } else if (m === "expected expression" && text[from - 1] === "#") {
    out.push(escapeFix([from - 1], "#"));
  } else if (/^the character `#` is not valid in code/.test(m)) {
    const hash = text.indexOf("#", from);
    if (hash >= 0 && hash <= to) out.push({ label: "Enlever {x}", vars: { x: "#" }, edits: [{ from: hash, to: hash + 1, insert: "" }] });
  } else if (/^unexpected closing (bracket|brace|paren)/.test(m) && at.length === 1) {
    out.push({ label: "Enlever {x}", vars: { x: at }, edits: [{ from, to, insert: "" }] });
    if (d.hints.some((h) => h.includes("backslash"))) out.push(escapeFix([from], at));
  } else if (m === "expected semicolon or line break" && /[)\]}]/.test(text[from] ?? "")) {
    out.push({ label: "Enlever {x}", vars: { x: text[from]! }, edits: [{ from, to: from + 1, insert: "" }] });
  } else if (m === "cannot reference heading without numbering") {
    out.push({ label: "Numéroter les titres", edits: [{ from: 0, to: 0, insert: '#set heading(numbering: "1.")\n' }] });
  } else if (m === "expected comma") {
    out.push(insertFix("Ajouter {x} qui manque", from, ",", ","));
  } else if (m.startsWith("unknown variable: ")) {
    out.push(...unknownName(text, from, to, d, ctx));
  } else if (/^label `<.*>` does not exist/.test(m)) {
    const name = /<(.*)>/.exec(m)![1]!;
    const sign = text[from] === "@" ? from : -1;
    const mail = sign > 0 && /[\p{L}\p{N}]/u.test(text[sign - 1]!);
    const near = mail ? null : nearest(name, ctx.labels);
    if (near && sign >= 0) {
      const ref = replaceFix(from, to, "@" + near), def = renameLabel(text, name, near, ctx);
      out.push(...(def ? [def, ref] : [ref]));
    }
    if (sign >= 0) out.push(escapeFix([sign], "@"));
  } else if (m.startsWith("file not found")) {
    out.push(...missingFile(text, from, to, ctx));
  }
  // Typst itself says what should have been written: "did you mean 12pt?".
  const said = d.hints.map((h) => /did you mean `?([^`?]+?)`?\?$/.exec(h)?.[1]).find(Boolean);
  if (said && at && !at.includes("\n") && !out.length) out.push(replaceFix(from, to, said));
  return out;
}

/**
 * The mistake is in the label ("<fig:plaque_signaletiqu>") and not in the reference: a project file has the referenced name, and
 * nobody else uses the label. Otherwise null.
 */
function renameLabel(text: string, name: string, near: string, ctx: FixContext): QuickFix | null {
  const tag = `<${near}>`, at = text.indexOf(tag);
  if (at < 0 || text.indexOf(tag, at + 1) >= 0 || ctx.cited?.includes(near)) return null;
  const last = (s: string) => s.split(":").pop()!.toLowerCase();
  const stems = ctx.files.map((f) => f.split("/").pop()!.replace(/\.[^.]+$/, "").toLowerCase());
  return stems.includes(last(name)) && !stems.includes(last(near)) ? replaceFix(at, at + tag.length, `<${name}>`) : null;
}

function unclosedDollar(text: string, reported: number): QuickFix[] {
  // Typst reports the LAST "$" of the document; the culprit is in the first paragraph with an odd number of them.
  const all = dollars(text);
  let group: number[] = [];
  for (let i = 0; i < all.length; ) {
    const end = paragraphEnd(text, all[i]!);
    const here = all.filter((x) => x >= all[i]! && x < end);
    if (here.length % 2) { group = here; break; }
    i += here.length;
  }
  if (!group.length) group = [reported];
  const price = group.filter((x) => /\d[ \u00a0\u202f]?$/.test(text.slice(Math.max(0, x - 2), x)) && !/^\S*\$/.test(text.slice(x + 1, x + 12)));
  const last = group[group.length - 1]!;
  const escape = escapeFix(price.length % 2 ? price : [last], "$");
  const block = /\s/.test(text[last + 1] ?? " ");
  const word = /^.*?(?=[.,;:!?)]*(\s|$))/.exec(text.slice(last + 1))![0].length;
  const close: QuickFix = block
    ? insertFix("Fermer l'équation avec {x}", lineEnd(text, last), " $", "$")
    : insertFix("Fermer l'équation avec {x}", last + 1 + word, "$", "$");
  return price.length % 2 ? [escape, close] : [close, escape];
}

function unknownName(text: string, from: number, to: number, d: Pick<Diag, "hints">, ctx: FixContext): QuickFix[] {
  const out: QuickFix[] = [];
  const name = text.slice(from, to);
  if (d.hints.some((h) => h.includes("placing it in quotes"))) {
    const all = dollars(text);
    const i = all.findIndex((x, n) => n % 2 === 0 && x < from && (all[n + 1] ?? Infinity) >= to);
    const [open, close] = i < 0 ? [-1, -1] : [all[i]!, all[i + 1] ?? text.length];
    const math = open < 0 ? "" : text.slice(open + 1, close);
    if (/\\[A-Za-z]/.test(math)) {
      const r = latexMathToTypst(math);
      const pad = /^\s/.test(math) ? " " : "";
      if (!r.unknown.length) out.push({ label: "Traduire cette formule LaTeX en Typst", edits: [{ from: open + 1, to: close, insert: pad + r.typst + pad }] });
      return out;
    }
    if (open > 0 && /\d[ \u00a0\u202f]?$/.test(text.slice(Math.max(0, open - 2), open)) && close < text.length) out.push(escapeFix([open, close], "$"));
    out.push({ label: "Écrire {x} comme un mot, entre guillemets", vars: { x: name }, edits: [{ from, to, insert: `"${name}"` }] });
    return out;
  }
  const near = FRENCH[name.toLowerCase()] ?? nearest(name, [...ctx.names, ...TYPST_NAMES]);
  if (near) out.push(replaceFix(from, to, near));
  if (text[from - 1] === "#" && !/^[([.]/.test(text.slice(to))) out.push(escapeFix([from - 1], "#"));
  return out;
}

/** Quotes around the path mentioned by the error. */
function quotedAt(text: string, from: number, to: number): { from: number; to: number; value: string } | null {
  const m = /"([^"\n]*)"/.exec(text.slice(from, to));
  return m ? { from: from + m.index, to: from + m.index + m[0].length, value: m[1]! } : null;
}

function missingFile(text: string, from: number, to: number, ctx: FixContext): QuickFix[] {
  const q = quotedAt(text, from, to);
  if (!q || q.value.startsWith("@")) return [];
  const base = (p: string) => p.split("/").pop()!.toLowerCase();
  const stem = (p: string) => base(p).replace(/\.[^.]+$/, "");
  const kind = KINDS.find((k) => k.test(q.value)) ?? (/image\s*\(\s*$/.test(text.slice(0, q.from)) ? KINDS[0]! : null);
  const same = ctx.files.filter((f) => f !== ctx.path && (kind ? kind.test(f) : true));
  const score = (f: string) => (base(f) === base(q.value) ? 0 : stem(f) === stem(q.value) ? 1 : distance(stem(f), stem(q.value)) <= 2 && stem(q.value).length > 4 ? 2 : 3);
  const sorted = same.map((f) => ({ f, s: score(f) })).sort((a, b) => a.s - b.s || a.f.localeCompare(b.f));
  const out = sorted.filter((x) => x.s < 3).slice(0, 2).map(({ f }) => replaceFix(q.from, q.to, `"${pathFrom(ctx.path, f)}"`));
  out.push({ label: "Choisir un fichier du projet…", edits: [], pick: { files: sorted.map((x) => x.f), at: { from: q.from, to: q.to } } });
  return out;
}

/** Applies fixes to a text (from the end to the start). */
export function applyEdits(text: string, edits: FixEdit[]): string {
  return [...edits].sort((a, b) => b.from - a.from).reduce((s, e) => s.slice(0, e.from) + e.insert + s.slice(e.to), text);
}
