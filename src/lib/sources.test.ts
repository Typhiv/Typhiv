import { expect, it } from "vitest";
import type { BibSource } from "../api";
import { EN } from "../i18n/en";
import { FIELD_NAME, SOURCE_KINDS, authorLine, authorsOf, citation, joinAuthors, nameIn, otherFields, shownFields, sourceKey, sourceMatches, withField, yearOf } from "./sources";

const src = (fields: Record<string, string>, kind = "book"): BibSource => ({ key: "k", kind, fields: Object.entries(fields) });

it("authors: one per line, a name in braces stays whole", () => {
  expect(authorsOf("Curie, Marie and Haug, Martin  AND {Bell and Howell} and others")).toEqual(["Curie, Marie", "Haug, Martin", "{Bell and Howell}", "others"]);
  expect(authorsOf("")).toEqual([]);
  expect(authorsOf("Anderson, Sandy")).toEqual(["Anderson, Sandy"]);
  expect(joinAuthors("Curie, Marie\n\n  Haug, Martin \n")).toBe("Curie, Marie and Haug, Martin");
  expect(authorLine(src({ author: "{HEI} and Curie, M." }))).toBe("HEI; Curie, M.");
});

it("the name already used in the file is the one changed", () => {
  const s = src({ date: "2024-05-01", journaltitle: "Revue" }, "article");
  expect(nameIn(s, "year")).toBe("date");
  expect(nameIn(s, "journal")).toBe("journaltitle");
  expect(nameIn(src({}), "year")).toBe("year");
  expect(yearOf(s)).toBe("2024");
  expect(withField(s, "date", "2025").fields).toEqual([["date", "2025"], ["journaltitle", "Revue"]]);
});

it("fields shown: those of the type, those already filled in; the others are only named", () => {
  const s = src({ author: "A", title: "T", date: "2020", pages: "1-2", abstract: "…", keywords: "x" });
  expect(shownFields(s)).toEqual(["publisher", "address", "edition", "pages", "doi", "url"]);
  expect(otherFields(s)).toEqual(["abstract", "keywords"]);
});

it("word after @ from the author and the year", () => {
  const no = () => false;
  expect(sourceKey(src({ author: "Müller-Späth, Jörg and X, Y", year: "2024" }), no)).toBe("muller-spath2024");
  expect(sourceKey(src({ author: "Marie Curie", year: "1910" }), (k) => k === "curie1910")).toBe("curie1910-2");
  expect(sourceKey(src({ title: "Le moteur", year: "2020" }), no)).toBe("moteur2020");
  expect(sourceKey(src({}), no)).toBe("");
});

it("citation, search", () => {
  expect([citation("a:b-c.d"), citation("fin."), citation("été2"), citation("10.1/x")]).toEqual(["@a:b-c.d", '#cite(label("fin."))', "@été2", '#cite(label("10.1/x"))']);
  const s = { ...src({ author: "Müller, J.", title: "{É}tude" }), file: "a", line: 1, uses: 0, editable: true };
  expect(["muller", "etude", "K"].map((q) => sourceMatches(s, q))).toEqual([true, true, true]);
  expect(sourceMatches(s, "autre")).toBe(false);
});

it("names of types and fields are translated", () => {
  for (const n of [...SOURCE_KINDS.map((k) => k.label), ...Object.values(FIELD_NAME)]) expect(n in EN, n).toBe(true);
});
