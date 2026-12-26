// "Diagram" window (like SmartArt graphics): the text typed (one line per item, indented lines for an
// organisation chart) becomes the call of a function of schemas.typ. Rules without side effects, tested alone.
import data from "./schemas.json";

export interface SchemaDef { id: string; fn: string; category: string; label: string; description: string; example: string[]; tree?: boolean }
export const SCHEMAS: SchemaDef[] = data.schemas as SchemaDef[];
export const SCHEMA_CATEGORIES: string[] = data.categories;
export const SCHEMA_COLORS: string[] = data.colors;
export const DEFAULT_COLORS = "couleurs";

/** Text typed → safe Typst content: characters that have a meaning in Typst are preceded by a backslash. */
export function markup(s: string): string {
  let out = s.trim().replace(/[\\#[\]$*_`<>@~/]/g, (c) => "\\" + c);
  // At the start of a text, "-", "+", "=" or "1." would make a list or heading.
  out = out.replace(/^([-+=])/, "\\$1").replace(/^(\d+)\./, "$1\\.");
  return out;
}

/** Non-empty lines. */
export const items = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Organisation chart node: text and children. */
export interface Node { text: string; kids: Node[] }

/**
 * Indented lines → tree. The first line is the head; a line more indented than the previous one is its child.
 * A second line as little indented as the head becomes a child of the head (an organisation chart has only one
 * head).
 */
export function tree(text: string): Node | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => ({ depth: l.replace(/\t/g, "  ").match(/^ */)![0].length, text: l.trim() }));
  if (!lines.length) return null;
  const root: Node = { text: lines[0]!.text, kids: [] };
  const stack: { depth: number; node: Node }[] = [{ depth: -1, node: root }];
  for (const l of lines.slice(1)) {
    while (stack.length > 1 && stack[stack.length - 1]!.depth >= l.depth) stack.pop();
    const node: Node = { text: l.text, kids: [] };
    stack[stack.length - 1]!.node.kids.push(node);
    stack.push({ depth: l.depth, node });
  }
  return root;
}

const nodeCode = (n: Node, pad: string): string =>
  n.kids.length ? `([${markup(n.text)}],\n${n.kids.map((k) => pad + "  " + nodeCode(k, pad + "  ")).join(",\n")},\n${pad})` : `([${markup(n.text)}],)`;

/** Typst code inserted into the document. `null`: nothing written. */
export function schemaCode(def: SchemaDef, text: string, colors = DEFAULT_COLORS): string | null {
  const opt = colors !== DEFAULT_COLORS ? `, couleurs: "${colors}"` : "";
  if (def.tree) {
    const t = tree(text);
    return t ? `#${def.fn}(${nodeCode(t, "")}${opt})` : null;
  }
  const xs = items(text);
  if (!xs.length) return null;
  return `#${def.fn}((\n${xs.map((x) => `  [${markup(x)}],`).join("\n")}\n)${opt})`;
}

/** Diagrams of a category ("All": all). */
export const inCategory = (cat: string | null) => (cat ? SCHEMAS.filter((s) => s.category === cat) : SCHEMAS);

/**
 * Import of the file drawing the diagram (`schema/cycle.typ`, or the old `schemas.typ`), after the other imports so as
 * to come before an old one (`null`: already there). Subfolder: from the root.
 */
export function schemasImport(text: string, helper: string, fn: string, file = "main.typ"): { at: number; insert: string } | null {
  if (new RegExp(`^#import\\s+"/?${helper.replace(/\./g, "\\.")}"`, "m").test(text)) return null;
  const imports = /^(?:\/\/[^\n]*\n)*(?:#import[^\n]*\n)*/.exec(text);
  return { at: imports ? imports[0].length : 0, insert: `#import "${/[\\/]/.test(file) ? "/" : ""}${helper}": ${helper.includes("/") ? fn : "*"}\n` };
}

/** Text inserted at the cursor: on its own line, separated from the text before by an empty line. */
export function schemaInsert(code: string, lineBefore: string): string {
  return (lineBefore.trim() ? "\n\n" : "") + code + "\n";
}

/** Swatch of each colour set (same colours as in schemas.typ, checked by a test). */
export const SCHEMA_SWATCHES: Record<string, { label: string; colors: string[] }> = data.swatches;
