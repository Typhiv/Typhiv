import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TextBoxPicker } from "../components/TextBoxPicker";
import { TEXT_BOX, textBoxCode, textBoxInsert, type TextBox } from "./text-box";

const b = (o: Partial<TextBox> = {}) => textBoxCode({ ...TEXT_BOX, ...o });

describe("bloc de texte", () => {
  it("les réglages de départ donnent un code lisible, un réglage par ligne", () => {
    expect(b({ text: "Bonjour" })).toBe(`#place(top + left,
  dx: 2cm, // vers la droite
  dy: 2cm, // vers le bas
  block(
    width: 7cm, // largeur
    height: auto, // hauteur (auto : selon le texte)
    fill: rgb("#fff3bf"), // couleur de fond
    stroke: 1pt + rgb("#e0a800"), // bordure
    radius: 4pt, // coins arrondis
    inset: 10pt, // espace autour du texte
  )[
    #set text(size: 12pt, fill: rgb("#222222")) // taille et couleur du texte
    Bonjour
  ]
)`);
  });
  it("à la suite, sans fond ni bordure ; cases vides ou folles", () => {
    const s = b({ placed: false, fill: null, border: null });
    expect(s).toMatch(/^#block\(/);
    expect(s).toContain("fill: none");
    expect(s).toContain("stroke: none");
    expect(s).toContain("Votre texte");
    expect(b({ size: NaN, width: -3, x: 1.23456, color: 'red") #x' })).not.toMatch(/NaN|-3cm|1\.234|#x/);
  });
  it("a toujours ses propres lignes", () => {
    expect(textBoxInsert("#x", "Avant ", " après")).toBe("\n\n#x\n\n");
    expect(textBoxInsert("#x", "", "")).toBe("#x\n");
  });
  it("la fenêtre montre chaque réglage demandé", () => {
    const html = renderToStaticMarkup(createElement(TextBoxPicker, { root: "R" }));
    for (const w of ["Taille du texte", "Vers la droite", "Vers le bas", "Largeur", "Hauteur", "Fond", "Bordure"]) expect(html, w).toContain(w);
  });
  it("cas compilés par le moteur (tests/builders.rs)", () => {
    const cases = Object.entries<Partial<TextBox>>({
      départ: {}, "à la suite": { placed: false }, "sans fond ni bordure": { fill: null, border: null }, "hauteur fixe": { height: 3, x: -1, y: 0.5 },
      "plusieurs lignes": { text: "*Gras* et _penché_\n\n- un\n- deux\n\n= Titre" }, "bornes": { size: NaN, width: 0, radius: 999, thick: 0, inset: 0 },
    }).map(([name, o]) => ({ name, typst: "Avant" + textBoxInsert(b(o), "Avant", "Après") + "Après" }));
    const file = "src/lib/text-box.cases.json", text = JSON.stringify({ cases }, null, 1) + "\n";
    if (process.env.ECRIRE_CAS || !existsSync(file)) writeFileSync(file, text);
    expect(readFileSync(file, "utf8").replace(/\r\n/g, "\n")).toBe(text);
  });
});
