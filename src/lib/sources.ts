// "Sources" window: which fields each type of source shows, authors one per line, "@" word suggested, words found by a search.
import type { BibSource, ListedSource } from "../api";
import { keyFor } from "./glossary";

/** Types offered, with the fields to fill in after author, title and year. A field may have several names (BibTeX, BibLaTeX): the first is written. */
export const SOURCE_KINDS: { id: string; label: string; fields: string[] }[] = [
  { id: "book", label: "Livre", fields: ["publisher", "address", "edition"] },
  { id: "article", label: "Article de revue", fields: ["journal", "volume", "number", "pages"] },
  { id: "online", label: "Site web", fields: ["url", "urldate", "organization"] },
  { id: "inproceedings", label: "Article de conférence", fields: ["booktitle", "pages", "publisher"] },
  { id: "phdthesis", label: "Thèse", fields: ["school", "address"] },
  { id: "mastersthesis", label: "Mémoire de master", fields: ["school", "address"] },
  { id: "techreport", label: "Rapport", fields: ["institution", "number"] },
  { id: "misc", label: "Autre", fields: ["howpublished", "note"] },
];

export const FIELD_NAME: Record<string, string> = {
  title: "Titre", year: "Année", publisher: "Maison d'édition", address: "Ville", edition: "Édition", journal: "Revue", volume: "Volume", number: "Numéro", pages: "Pages",
  url: "Adresse du site", urldate: "Consulté le", organization: "Organisation", booktitle: "Nom de la conférence", school: "École ou université", institution: "Organisme", howpublished: "Où la trouver", note: "Remarque", doi: "DOI",
};

/** Same field, other name: the one already written in the file is the one that is changed. */
const TWINS: Record<string, string[]> = { year: ["date"], journal: ["journaltitle"], address: ["location"], school: ["institution"], institution: ["school"], urldate: [] };

export const valueOf = (s: BibSource, name: string) => s.fields.find((f) => f[0] === name)?.[1] ?? "";
/** Name under which this source writes this field. */
export const nameIn = (s: BibSource, name: string) => [name, ...(TWINS[name] ?? [])].find((n) => s.fields.some((f) => f[0] === n)) ?? name;

/** Fields shown for this source: those of its type, then the DOI and the address. */
export function shownFields(s: BibSource): string[] {
  const own = SOURCE_KINDS.find((k) => k.id === s.kind)?.fields ?? [];
  const more = Object.keys(FIELD_NAME).filter((n) => n !== "title" && n !== "year" && !own.includes(n) && s.fields.some((f) => f[0] === nameIn(s, n) && nameIn(s, n) === n));
  return [...new Set([...own, ...more, "doi", "url"])];
}

/** Fields kept in the file, but not shown in the form. */
export const otherFields = (s: BibSource) => {
  const seen = new Set(["author", ...["title", "year", ...shownFields(s)].map((n) => nameIn(s, n))]);
  return s.fields.map((f) => f[0]).filter((n) => !seen.has(n));
};

export const withField = (s: BibSource, name: string, value: string): BibSource =>
  ({ ...s, fields: s.fields.some((f) => f[0] === name) ? s.fields.map((f) => (f[0] === name ? [name, value] as [string, string] : f)) : [...s.fields, [name, value]] });

/** "A and B" → ["A", "B"]; a name in braces ("{Bell and Howell}") stays whole. */
export function authorsOf(value: string): string[] {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "{") depth++; else if (value[i] === "}") depth--;
    const and = depth === 0 ? /^\s+and\s+/i.exec(value.slice(i, i + 40)) : null;
    if (and) { out.push(value.slice(from, i)); from = i + and[0].length; i = from - 1; }
  }
  out.push(value.slice(from));
  return out.map((a) => a.trim()).filter(Boolean);
}
export const joinAuthors = (lines: string) => lines.split("\n").map((l) => l.trim()).filter(Boolean).join(" and ");

const plain = (s: string) => s.replace(/[{}]/g, "");
/** Authors for reading: "Curie, Marie; Haug, Martin". */
export const authorLine = (s: BibSource) => authorsOf(valueOf(s, "author")).map(plain).join("; ");
export const titleOf = (s: BibSource) => plain(valueOf(s, "title"));
export const yearOf = (s: BibSource) => plain(valueOf(s, nameIn(s, "year"))).slice(0, 4);

/** "Curie, Marie", 1910 → "curie1910". */
export function sourceKey(s: BibSource, taken: (key: string) => boolean): string {
  const first = plain(authorsOf(valueOf(s, "author"))[0] ?? "");
  const last = first.includes(",") ? first.split(",")[0]! : first.split(/\s+/).pop()!;
  return keyFor(`${last || (titleOf(s).split(/\s+/).find((w) => w.length > 3) ?? "")}${yearOf(s)}`, taken);
}

/** What cites this source: "@key", or the long form when "@" would not read it whole ("10.1000/xyz"). */
export const citation = (key: string) => (/^[\p{L}\p{N}_](?:[\p{L}\p{N}_:.-]*[\p{L}\p{N}_])?$/u.test(key) ? `@${key}` : `#cite(label(${JSON.stringify(key)}))`);

const flat = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const sourceMatches = (s: ListedSource, query: string) => flat([s.key, titleOf(s), authorLine(s), yearOf(s)].join(" ")).includes(flat(query.trim()));
