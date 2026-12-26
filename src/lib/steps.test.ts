import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stepsEdit } from "./steps";

/** `|`: cursor; two `|`: selection. Result with the fields filled in with their name. */
function run(s: string): string | null {
  const i = s.indexOf("|"), j = s.indexOf("|", i + 1);
  const doc = s.replaceAll("|", "");
  const r = stepsEdit(doc, i, j < 0 ? i : j - 1);
  if (!r) return null;
  const out = doc.slice(0, r.from) + r.insert + doc.slice(r.to);
  // Like the editor: the following lines of a template take the line's indentation.
  if (r.caret === null) return out;
  const pad = /[ \t]*$/.exec(out.slice(0, r.caret))![0];
  return out.slice(0, r.caret) + r.tpl.replace(/\$\{([^}]*)\}/g, "$1").replaceAll("\n", "\n" + pad) + out.slice(r.caret);
}

const CASES: [string, string, string][] = [
  ["après une liste", "= A\n\n- un|\n\n= B\ntexte", "#pas-a-pas[\n= A\n\n- un\n#apparait(2)[- Point suivant]\n]\n\n= B\ntexte"],
  ["ligne vide", "= A\n\n- un\n|\n\n= B", "#pas-a-pas[\n= A\n\n- un\n#apparait(2)[- Point suivant]\n]\n\n\n= B"],
  ["titre seul", "= A|\n\n= B", "#pas-a-pas[\n= A\n- Premier point\n#apparait(2)[- Deuxième point]\n]\n\n= B"],
  ["curseur sur le titre", "= A|\n- un\n- deux", "#pas-a-pas[\n= A\n- un\n- deux\n#apparait(2)[- Point suivant]\n]"],
  ["au milieu", "= A\n- un|\n- deux\n", "#pas-a-pas[\n= A\n- un\n#apparait(2)[- Point suivant]\n- deux\n]\n"],
  ["encore une étape", "#pas-a-pas[\n  = A\n\n  - un\n  #apparait(2)[- deux]|\n]\n\n= B", "#pas-a-pas[\n  = A\n\n  - un\n  #apparait(2)[- deux]\n  #apparait(3)[- Point suivant]\n]\n\n= B"],
  ["après le bloc", "#pas-a-pas[\n= A\n- un\n#apparait(2)[- deux]\n]\n|", "#pas-a-pas[\n= A\n- un\n#apparait(2)[- deux]\n#apparait(3)[- Point suivant]\n]\n"],
  ["ancien bloc, titre dehors", "= A\n#pas-a-pas[\n  - un\n  #apparait(2)[- deux]|\n]\n\n= B", "#pas-a-pas[\n= A\n\n  - un\n  #apparait(2)[- deux]\n  #apparait(3)[- Point suivant]\n]\n\n= B"],
  ["sélection", "= A\n- un\n|- deux|\n", "#pas-a-pas[\n= A\n- un\n#apparait(2)[- deux]\n]\n"],
  ["mots sélectionnés", "= A\nVoici |la suite| ici", "#pas-a-pas[\n= A\nVoici #apparait(2)[la suite] ici\n]"],
  ["dans une grille", "= A\n#grid(columns: 2,\n  [un|],\n  [deux],\n)\nfin", "#pas-a-pas[\n= A\n#grid(columns: 2,\n  [un],\n  [deux],\n)\n#apparait(2)[- Point suivant]\nfin\n]"],
  ["intervalle et signes", "= A\n- $[0, 1[$ et \\[ `]` // ]\n- b|", "#pas-a-pas[\n= A\n- $[0, 1[$ et \\[ `]` // ]\n- b\n#apparait(2)[- Point suivant]\n]"],
  ["après une page à part", "#page(fill: red)[Titre]\n\n= A\n- un|", "#page(fill: red)[Titre]\n\n#pas-a-pas[\n= A\n- un\n#apparait(2)[- Point suivant]\n]"],
  ["pages coupées à la main", "texte\n#pagebreak()\n= A\n- un|\n= Même page\n#pagebreak()\nC", "texte\n#pagebreak()\n#pas-a-pas[\n= A\n- un\n#apparait(2)[- Point suivant]\n= Même page\n]\n#pagebreak()\nC"],
];

describe("apparition pas à pas : à la suite, dans la même diapositive", () => {
  it.each(CASES)("%s", (_n, before, after) => expect(run(before)).toBe(after));
  it("dans le doute, rien n'est déplacé", () => {
    for (const s of ["texte|", "#set text(size: 1pt)|\n= A", "= A\n#set text(red)\n- un|", "= A\n#figure([x]) <fig:a>\n- un|", "#page(fill: red)[\n  Titre|\n]\n= A", "= A\n|- un\n\n= B\n- x|", "= A\n#box[x|y] z|"]) expect(run(s), s).toBeNull();
  });
  it("cas compilés par le moteur (tests/slides.rs)", () => {
    const text = JSON.stringify({ cases: CASES.map(([name, before]) => ({ name, typst: run(before) })) }, null, 1) + "\n", file = "src/lib/steps.cases.json";
    if (process.env.ECRIRE_CAS || !existsSync(file)) writeFileSync(file, text);
    expect(readFileSync(file, "utf8").replace(/\r\n/g, "\n")).toBe(text);
  });
});
