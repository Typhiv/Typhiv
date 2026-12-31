// Cursor never put in the text: nothing may be written before the settings (seen on 31 Dec 2026, an almost empty first page).
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { expect, it } from "vitest";
import { beforeText, textEnd, textStart } from "./insert-place";

const HEAD = '/* Mémoire */\n// réglages\n#import "/references/glossaire.typ": avec-glossaire\n#show: avec-glossaire\n\n#set page(\n  numbering: "1",\n  header: [Logo ( https://typst.app // x\n  ],\n)\n#show heading: it => {\n  it\n}\n#let f(x) = "a ) \\" ["\n\n';

it("finds where the text starts, whatever the settings contain", () => {
  for (const text of ["#outline()\n", "= Titre\n", "Bonjour.\n", "#title[A]", "- point"]) {
    expect(textStart(HEAD + text), text).toBe(HEAD.length);
    expect(textStart(text)).toBe(0);
  }
  expect(textStart(HEAD)).toBe(HEAD.length);
  expect(textStart("")).toBe(0);
  // Bracket never closed: everything is a setting, no endless search.
  expect(textStart("#set page(\n= A")).toBe(14);
});

it("only a cursor between the settings is out of place", () => {
  const doc = HEAD + "= Titre\nTexte.\n", at = (s: string) => doc.indexOf(s);
  for (const p of [0, 5, at("#import"), at("#show: avec") + 3, at("#show: avec-glossaire") + 21, at("#show heading"), at("#let")]) expect(beforeText(doc, p), String(p)).toBe(true);
  // In the header of the page, in a rule, just before the text, in it, at the end.
  for (const p of [at("Logo") + 4, at("  it\n") + 4, HEAD.length - 1, HEAD.length, at("Texte"), doc.length]) expect(beforeText(doc, p), String(p)).toBe(false);
  for (const d of ["", "Texte sans réglage.", "// note\nTexte."]) expect(beforeText(d, 0), d).toBe(false);
  expect(beforeText('#set text(lang: "fr")\n', 0)).toBe(true);
  expect(beforeText('#set text(lang: "fr")\n', 22)).toBe(false);
});

it("the end of the text is before its lists and its bibliography", () => {
  const doc = "= A\nFin.\n\n\n#tables-glossaire()\n\n#bibliography(\"r.bib\")\n";
  expect(textEnd(doc)).toEqual({ from: 8, to: 11, closing: true });
  expect(textEnd("= A\nFin.\n\n")).toEqual({ from: 8, to: 10, closing: false });
});

it("included templates: the text is found in each of them", () => {
  const root = "crates/typhive-core/templates";
  let n = 0;
  for (const l of ["", "/en", "/de"]) for (const d of readdirSync(root + l)) {
    const f = `${root}${l}/${d}/main.typ`;
    if (!existsSync(f)) continue;
    const doc = readFileSync(f, "utf8").replace(/\r\n/g, "\n"), start = textStart(doc);
    n++;
    expect(start, f).toBeLessThan(doc.length);
    expect(doc.slice(start), f).not.toMatch(/^#(?:set|show|import|let)\b/);
    expect(doc.slice(0, start), f).not.toMatch(/^= /m);
    if (/^#(?:set|show|import)\b/m.test(doc.slice(0, start))) expect(beforeText(doc, 0), f).toBe(true);
  }
  expect(n).toBeGreaterThan(20);
});
