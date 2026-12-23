import { describe, expect, it } from "vitest";
import { definitionLines } from "./peek";

const shown = (text: string, line = 1) => definitionLines(text, line);

describe("code montré par « Voir la définition ici »", () => {
  it("une fonction entière, avec ses commentaires, et rien d'après", () => {
    const src = "= Titre\n\n/// Un chant.\n// à garder\n#let chant(titre, corps) = {\n  let n = 1\n  [= #titre (#n)]\n  corps\n}\n\n#chant[a][b]\n";
    expect(shown(src, 5)).toEqual({ first: 3, text: src.split("\n").slice(2, 9).join("\n") });
  });
  it("une ligne simple", () => { expect(shown("#let a = 1\n#let b = 2\n", 1)).toEqual({ first: 1, text: "#let a = 1" }); });
  it("crochets dans un texte, une chaîne, un commentaire ou du code cité : pas comptés", () => {
    for (const body of ['"}" + "\\"{"', "[l'été \" :-) \\] fin]", "{ // }\n  1\n}", "```\n{\n```", "[http://a.ch/x \n b]", "{ /* } */ 2 }"]) {
      expect(shown(`#let f = ${body}\nsuite`, 1).text).toBe(`#let f = ${body}`);
    }
  });
  it("suite à la ligne suivante (calcul, else)", () => {
    expect(shown("#let a =\n  3\nx", 1).text).toBe("#let a =\n  3");
    expect(shown("#let f(x) = if x { 1 }\nelse { 2 }\nx", 1).text).toBe("#let f(x) = if x { 1 }\nelse { 2 }");
  });
  it("paramètres sur plusieurs lignes", () => {
    const src = "#let f(\n  a,\n  b: (1, 2),\n) = [\n  #a\n]\ntexte";
    expect(shown(src, 1).text).toBe(src.slice(0, -6));
  });
  it("une étiquette : quelques lignes autour", () => {
    const src = Array.from({ length: 30 }, (_, i) => `l${i + 1}`).join("\n");
    expect(shown(src, 10)).toEqual({ first: 8, text: Array.from({ length: 10 }, (_, i) => `l${i + 8}`).join("\n") });
    expect(shown("seule", 9).text).toBe("seule");
  });
  it("crochet jamais fermé : s'arrête quand même, à 200 lignes au plus", () => {
    expect(shown("#let f = {\n" + "x\n".repeat(500), 1).text.split("\n")).toHaveLength(200);
  });
});
