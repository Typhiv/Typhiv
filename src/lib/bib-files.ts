// Which .bib file a new reference goes into (« Biblio » panel).
import type { RefReport } from "../api";

/** Where the first source goes when the project has none (engine: `glossary::BIB_FILE`). */
export const NEW_BIB = "references/refs.bib";

const isBib = (f: string) => /\.bib$/i.test(f);

/** Files to offer, each once: the one the document uses first (`target` when nothing was chosen), then the others. */
export function bibFiles(rep: Pick<RefReport, "used_bibs" | "entries"> | null, sources: string[] | null): string[] {
  const all = [...new Set([...(rep?.used_bibs ?? []), ...(rep?.entries ?? []).map((e) => e.file), ...(sources ?? [])].filter(isBib))];
  return all.length ? all : [NEW_BIB];
}

/** Name typed for a new file: « \ », « ./ » and « .. » tidied, « .bib » added. Empty: nothing usable was typed. */
export function newBibName(typed: string): string {
  const parts: string[] = [];
  for (const p of typed.trim().replace(/\\/g, "/").split("/")) {
    if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p);
  }
  const name = parts.join("/");
  return !name || isBib(name) ? name : `${name}.bib`;
}
