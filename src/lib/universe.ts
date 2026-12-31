// Typst Universe templates: identifiers and search without accents.
import type { UniTemplate } from "../api";

/** Identifier used by "Create a project" for a template of Typst's catalogue. */
export const uniId = (t: Pick<UniTemplate, "name" | "version">) => `uni:${t.name}:${t.version}`;
export const isUniId = (id: string) => id.startsWith("uni:");

/** Lower case without accents: "Thése" finds "these". */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Readable name: "charged-ieee" → "Charged ieee". */
export function prettyName(name: string): string {
  const s = name.replace(/[-_]+/g, " ").trim();
  return s ? s[0]!.toUpperCase() + s.slice(1) : name;
}

/**
 * Search in the catalogue: all the words typed must be found (name, description, keywords, categories,
 * disciplines, authors). A word of the name counts more than a word of the description.
 */
export function searchUniverse(items: UniTemplate[], query: string): UniTemplate[] {
  const words = fold(query).split(/[\s,;]+/).filter(Boolean);
  if (words.length === 0) return items;
  const scored: { t: UniTemplate; score: number }[] = [];
  for (const t of items) {
    const name = fold(t.name.replace(/[-_]+/g, " "));
    const kw = fold([...t.keywords, ...t.categories, ...t.disciplines].join(" "));
    const rest = fold(`${t.description} ${t.authors.join(" ")}`);
    let score = 0;
    let ok = true;
    for (const w of words) {
      let s = 0;
      if (name === w) s = 10;
      else if (name.split(" ").some((p) => p.startsWith(w))) s = 6;
      else if (name.includes(w)) s = 4;
      else if (kw.includes(w)) s = 3;
      else if (rest.includes(w)) s = 1;
      if (s === 0) { ok = false; break; }
      score += s;
    }
    if (ok) scored.push({ t, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.t.name.localeCompare(b.t.name)).map((x) => x.t);
}
