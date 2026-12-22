// Fenêtre « Schéma » (comme les graphiques SmartArt) : le texte tapé (une ligne par élément, lignes décalées pour un
// organigramme) devient l'appel d'une fonction de schemas.typ. Règles sans effet de bord, testées seules.
import data from "./schemas.json";

export interface SchemaDef { id: string; fn: string; category: string; label: string; description: string; example: string[]; tree?: boolean }
export const SCHEMAS: SchemaDef[] = data.schemas as SchemaDef[];
export const SCHEMA_CATEGORIES: string[] = data.categories;
export const SCHEMA_COLORS: string[] = data.colors;
export const DEFAULT_COLORS = "couleurs";

/** Texte tapé → contenu Typst sûr : les signes qui ont un sens en Typst sont précédés d'une barre oblique. */
export function markup(s: string): string {
  let out = s.trim().replace(/[\\#[\]$*_`<>@~/]/g, (c) => "\\" + c);
  // En début de texte, « - », « + », « = » ou « 1. » feraient une liste ou un titre.
  out = out.replace(/^([-+=])/, "\\$1").replace(/^(\d+)\./, "$1\\.");
  return out;
}

/** Lignes non vides. */
export const items = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Nœud d'organigramme : texte et enfants. */
export interface Node { text: string; kids: Node[] }

/**
 * Lignes décalées → arbre. La première ligne est la tête ; une ligne plus décalée que la précédente est son enfant.
 * Une seconde ligne aussi peu décalée que la tête devient un enfant de la tête (un organigramme n'a qu'une tête).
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

/** Code Typst inséré dans le document. `null` : rien d'écrit. */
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

/** Schémas d'une catégorie (« Tous » : tous). */
export const inCategory = (cat: string | null) => (cat ? SCHEMAS.filter((s) => s.category === cat) : SCHEMAS);

/** Le fichier importe déjà schemas.typ. */
export const usesSchemas = (text: string) => /#import\s+"\/?schemas\.typ"/.test(text);

/** `#import "schemas.typ": *` tout en haut, après les autres imports (`null` : déjà là). Sous-dossier : depuis la racine. */
export function schemasImport(text: string, file = "main.typ"): { at: number; insert: string } | null {
  if (usesSchemas(text)) return null;
  const imports = /^(?:\/\/[^\n]*\n)*(?:#import[^\n]*\n)*/.exec(text);
  const path = /[\\/]/.test(file) ? "/schemas.typ" : "schemas.typ";
  return { at: imports ? imports[0].length : 0, insert: `#import "${path}": *\n` };
}

/** Texte inséré au curseur : sur sa propre ligne, séparé du texte d'avant par une ligne vide. */
export function schemaInsert(code: string, lineBefore: string): string {
  return (lineBefore.trim() ? "\n\n" : "") + code + "\n";
}

/** Nuancier de chaque jeu de couleurs (mêmes couleurs que dans schemas.typ, vérifié par un test). */
export const SCHEMA_SWATCHES: Record<string, { label: string; colors: string[] }> = data.swatches;
