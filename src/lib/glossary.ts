// Glossary window: names of the lists, key suggested from the short form, words found by a search.
import type { GlossList, GlossWord } from "../api";

/** Lists of a project, in the order of the window. */
export const KINDS = ["acronyms", "abbreviations", "terms", "other"] as const;
export const KIND_NAME: Record<GlossList["kind"], string> = { acronyms: "Acronymes", abbreviations: "Abréviations", terms: "Glossaire", other: "Autre liste" };

/** Lists Typhiv adds to a project without any (engine: `glossary::install`). */
export const STARTERS: Pick<GlossList, "kind" | "name" | "file">[] = [
  { kind: "acronyms", name: "mes-acronymes", file: "references/acronymes.typ" },
  { kind: "abbreviations", name: "mes-abreviations", file: "references/abreviations.typ" },
  { kind: "terms", name: "mes-termes", file: "references/termes.typ" },
];

/** Tabs of the window: the project's lists, then those that are missing (made with the first word). Asked by the user: the button to add stays. */
export const tabsOf = <T extends { kind: string }>(lists: T[]) => [...lists, ...STARTERS.filter((s) => !lists.some((l) => l.kind === s.kind)).map((s) => ({ ...s, words: [] }))].sort((a, b) => KINDS.indexOf(a.kind as "other") - KINDS.indexOf(b.kind as "other"));

export const emptyWord = (): GlossWord => ({ key: "", short: "", long: "", plural: "", longplural: "", description: "" });

/** Word written after "@": "HES-SO" → "hes-so", "p. ex." → "p-ex"; another one if it is already taken. */
export function keyFor(short: string, taken: (key: string) => boolean): string {
  const base = short.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!base) return "";
  let key = base;
  for (let n = 2; taken(key); n++) key = `${base}-${n}`;
  return key;
}

const flat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const matches = (w: GlossWord, query: string) => flat([w.key, w.short, w.long, w.description].join(" ")).includes(flat(query.trim()));
