// File tree: built from the flat list of the engine, filtered, folded.
import type { Entry } from "../api";

export interface TreeNode { entry: Entry; name: string; depth: number; children: TreeNode[] }

/** Turns the flat list returned by Rust into a tree: folders first, then alphabetical order. */
export function buildTree(entries: Entry[]): TreeNode[] {
  const byPath = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" }));
  for (const entry of sorted) {
    const parts = entry.path.split("/");
    const node: TreeNode = { entry, name: parts[parts.length - 1], depth: parts.length - 1, children: [] };
    byPath.set(entry.path, node);
    const parent = parts.length > 1 ? byPath.get(parts.slice(0, -1).join("/")) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const order = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => Number(b.entry.is_dir) - Number(a.entry.is_dir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    nodes.forEach((n) => order(n.children));
  };
  order(roots);
  return roots;
}

const simple = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * List filter: keeps the files whose name contains `query` (accents and capitals ignored) with the folders
 * containing them. A folder whose name matches keeps all its content.
 */
export function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const q = simple(query.trim());
  if (!q) return nodes;
  const keep = (list: TreeNode[]): TreeNode[] => list.flatMap((n) => {
    if (simple(n.name).includes(q)) return [n];
    const children = keep(n.children);
    return children.length ? [{ ...n, children }] : [];
  });
  return keep(nodes);
}

/** Flattens the tree taking folded folders into account. */
export function flatten(nodes: TreeNode[], collapsed: Set<string>): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (list: TreeNode[]) => {
    for (const n of list) {
      out.push(n);
      if (n.entry.is_dir && !collapsed.has(n.entry.path)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

export const dirname = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
export const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** Name of a file chosen on the computer: Windows gives "C:\\Users\\…", and `basename` would keep the whole path. */
export const chosenName = (p: string) => p.slice(Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")) + 1);
export const isTypst = (p: string) => p.toLowerCase().endsWith(".typ");

/**
 * Renaming a file and forgetting its extension ("code.typ" → "code"): it is kept, otherwise Typhiv would no longer
 * recognise it (no highlighting, spelling or grammar). A name with another extension is left as is.
 */
export function keepExtension(from: string, to: string, isDir: boolean): string {
  if (isDir) return to;
  const ext = /^.+(\.[^./]+)$/.exec(basename(from))?.[1]; // ".gitignore" has no extension: it is its name
  const name = basename(to);
  return ext && !name.includes(".") ? to + ext : to;
}

/** Files added by Typhiv itself: they are not chapters. */
const HELPERS = new Set(["diapo.typ", "schemas.typ", "graphiques.typ", "video.typ", "encadres.typ", "calque.typ", "annotations.typ", "annotations/annotations.typ"]);

/** Typst documents of the project, in folder order, without Typhiv's tools nor the shared files. */
export const chapters = (tree: Entry[]): string[] => tree.filter((e) => !e.is_dir && e.kind === "typst" && !HELPERS.has(e.path) && !/^(?:communs|schema)\//.test(e.path)).map((e) => e.path);
