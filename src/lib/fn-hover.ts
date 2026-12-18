// Bulle d'aide au survol pour les fonctions définies dans le projet (`#let photo(img, legende: none) = …`) :
// on montre ce qu'elles attendent, leur commentaire et où elles sont écrites.
import { api, type FnDef } from "../api";

/** Nom Typst (lettres, chiffres, - et _) sous la colonne `col` (à partir de 0) de la ligne. */
export function wordAt(line: string, col: number): string | null {
  const ok = (c: string | undefined) => !!c && /[\p{L}\p{N}_-]/u.test(c);
  let a = col, b = col;
  while (a > 0 && ok(line[a - 1])) a--;
  while (b < line.length && ok(line[b])) b++;
  const w = line.slice(a, b).replace(/^-+|-+$/g, "");
  return w && !/^\d/.test(w) ? w : null;
}

/** Nom d'une fonction appelée (`figure(`, `#image(`, `table.cell(`) sous la colonne `col` : position juste après sa
 *  parenthèse, pour montrer tous ses paramètres au survol. null : ce n'est pas un appel. */
export function callParenAfter(line: string, col: number): number | null {
  const ok = (c: string | undefined) => !!c && /[\p{L}\p{N}_.-]/u.test(c);
  let b = col;
  if (!ok(line[b]) && !ok(line[b - 1])) return null;
  while (b < line.length && ok(line[b])) b++;
  return line[b] === "(" ? b + 1 : null;
}

/** Nom de l'étiquette posée (« <fig:carte> ») à cet endroit de la ligne. */
export function definedLabelAt(line: string, col: number): string | null {
  for (const m of line.matchAll(/<([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)>/gu)) {
    if (col >= m.index && col <= m.index + m[0].length) return m[1]!;
  }
  return null;
}

/** Nom de l'étiquette citée (« @fig:carte ») à cet endroit de la ligne. */
export function labelAt(line: string, col: number): string | null {
  for (const m of line.matchAll(/@([\p{L}\p{N}_][\p{L}\p{N}_:.-]*)/gu)) {
    if (col >= m.index && col <= m.index + m[0].length) return m[1]!.replace(/[.:]+$/, "");
  }
  return null;
}

/** Les trois parties de la bulle : comment l'écrire, ce que dit son commentaire, où elle est définie. */
export function fnTip(f: FnDef): { usage: string; doc: string; file: string; line: number } {
  return { usage: `#${f.name}(${f.params})`, doc: f.doc, file: f.file, line: f.line };
}

const cache = new Map<string, { at: number; fns: Promise<FnDef[]> }>();
/** Fonctions du projet, relues au plus toutes les 10 s (le survol est fréquent). */
export function projectFns(root: string, unsaved: () => Record<string, string>, now = Date.now()): Promise<FnDef[]> {
  const c = cache.get(root);
  if (c && now - c.at < 10_000) return c.fns;
  const fns = api.projectFunctions(root, unsaved()).catch(() => [] as FnDef[]);
  cache.set(root, { at: now, fns });
  return fns;
}
