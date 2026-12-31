import { describe, expect, it } from "vitest";
import type { ListedSource } from "../api";
import { checkSources, READY_GROUPS, scanText, sortIssues } from "./ready";

const kinds = (file: string, text: string) => scanText(file, text).map((i) => `${i.kind}:${i.line}`);

describe("Prêt à rendre ?", () => {
  it("trouve les boîtes à faire, les surlignages et les TODO en commentaire", () => {
    const t = [
      "= Intro",
      "#todo[Ajouter la mesure du 12 mars]",
      "Texte #stabilo[à vérifier] ici.",
      "// TODO : relire",
      "// #stabilo[commenté : ne s'affiche pas]",
      "#let todo(body) = box(body)",
      "Le mot todo seul n'est pas un oubli.",
    ].join("\n");
    expect(kinds("a.typ", t)).toEqual(["todo:2", "highlight:3", "todo:4"]);
  });

  it("figures sans légende, même sur plusieurs lignes ; une légende dans une image imbriquée ne compte pas", () => {
    const t = [
      '#figure(image("a.png"), caption: [Avec légende])',
      '#figure(image("b.png"))',
      "#figure(",
      '  table(columns: 2, [a (sans fin], [b]),',
      "  caption: [Tableau],",
      ")",
      '#figure(grid(columns: 2, figure(image("c.png"), caption: [Dedans])))',
      "#show figure: set text(size: 9pt)",
      '#figure(image("d.png"), caption: "une chaîne avec ) dedans")',
      '// #figure(image("e.png"))',
    ].join("\n");
    expect(kinds("a.typ", t)).toEqual(["caption:2", "caption:7"]);
  });

  it("version d'une langue laissée vide", () => {
    const t = [
      '#if config.langue == "fr" [Bonjour] else if config.langue == "en" [] else if config.langue == "de" [Hallo]',
      "#let titre = (fr: [Résumé], de: [ ], en: [Abstract])",
      "#let ok = (fr: [Oui], en: [Yes])",
    ].join("\n");
    expect(kinds("a.typ", t)).toEqual(["lang:1", "lang:2"]);
  });

  it("rien à signaler dans un fichier propre", () => {
    expect(scanText("a.typ", '= Titre\n#figure(image("x.png"), caption: [X]) <fig:x>\nVoir @fig:x.\n')).toEqual([]);
  });

  it("tri : erreurs d'abord, puis par fichier et ligne ; chaque groupe a un titre", () => {
    const s = sortIssues([
      { kind: "caption", file: "b.typ", line: 1, text: "" },
      { kind: "todo", file: "b.typ", line: 9, text: "" },
      { kind: "todo", file: "a.typ", line: 3, text: "" },
      { kind: "error", file: "z.typ", line: 1, text: "" },
    ]);
    expect(s.map((i) => `${i.kind}:${i.file}:${i.line}`)).toEqual(["error:z.typ:1", "todo:a.typ:3", "todo:b.typ:9", "caption:b.typ:1"]);
    expect(new Set(READY_GROUPS.map((g) => g[0])).size).toBe(8);
  });
});

describe("sources", () => {
  const src = (key: string, fields: Record<string, string>, more: Partial<ListedSource> = {}): ListedSource => ({ key, kind: "book", fields: Object.entries(fields), file: "r.bib", line: 1, uses: 1, editable: true, ...more });
  const whole = { author: "Curie, Marie", title: "Traité", year: "1910" };
  const said = (l: ListedSource[], full?: boolean) => checkSources(l, full).map((i) => i.text);

  it("nothing to say about complete sources, whatever the names of the fields", () => {
    expect(said([src("a", whole), src("b", { editor: "X", title: "Y", date: "2020-01-02" }), src("c", { title: "Page", organization: "HEI", year: "2024", url: "u", urldate: "2026-01-01" }, { kind: "online" }), src("d", { crossref: "a" }), src("e", { title: "Z" }, { editable: false })])).toEqual([]);
  });

  it("what is missing is named; a source never cited is only reported as such", () => {
    expect(said([src("a", { title: "T" }), src("b", { author: "{ }", year: "2020" })])).toEqual(["@a : il manque l'auteur, l'année", "@b : il manque l'auteur, le titre"]);
    expect(said([src("s", { ...whole, url: "u" }, { kind: "online" })])).toEqual(["@s : site web sans la date où vous l'avez consulté"]);
    expect(said([src("a", { title: "T" }, { uses: 0 })])).toEqual(["@a n'est jamais citée : elle n'apparaîtra pas dans la bibliographie"]);
    expect(said([src("a", { title: "T" }, { uses: 0 })], true)).toEqual(["@a : il manque l'auteur, l'année"]);
  });

  it("the same source twice: same DOI or same title, author and year; not two editions, nor a copy of the file", () => {
    expect(said([src("a", { ...whole, doi: "10.1/X" }), src("b", { author: "C", title: "Autre", year: "1911", doi: "https://doi.org/10.1/x" })])).toEqual(["@a et @b : la même source deux fois"]);
    expect(said([src("a", whole), src("b", { ...whole, title: "{TRAITE}." })])).toHaveLength(1);
    expect(said([src("a", whole), src("b", { ...whole, year: "1935" })])).toEqual([]);
    expect(said([src("a", whole), src("a", whole, { file: "copie.bib" })])).toEqual([]);
  });

  it("a whole library never cited takes one line", () => {
    const l = Array.from({ length: 300 }, (_, i) => src("k" + i, { ...whole, title: "T" + i }, { uses: 0 }));
    expect(said(l)).toEqual(["300 sources ne sont jamais citées : elles n'apparaîtront pas dans la bibliographie"]);
  });
});
