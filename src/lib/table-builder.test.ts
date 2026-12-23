// Tableaux visuels et collage depuis Excel ; formules visuelles. Le code produit est compilé par tests/builders.rs.
import { describe, expect, it } from "vitest";
import cases from "./table-builder.cases.json";
import { localPiece, matrixTypst, MATH_GROUPS, wrapMath } from "./math-builder";
import { setLang } from "../i18n";
import { localTpl } from "./slash-menu";
import { CELL_COLORS, needsWhite, paintCells, cellText, looksLikeTable, parseTsv, tableTypst, type TableOptions } from "./table-builder";

describe("collage depuis un tableur", () => {
  it("colonnes séparées par des tabulations, dernière ligne vide retirée, lignes courtes complétées", () => {
    expect(parseTsv("Nom\tValeur\r\nU\t230 V\r\nI\r\n")).toEqual([["Nom", "Valeur"], ["U", "230 V"], ["I", ""]]);
  });
  it("cellules entre guillemets d'Excel : retour à la ligne, tabulation et guillemet doublé gardés", () => {
    expect(parseTsv('"Ligne 1\nLigne 2"\tx\n"a\tb"\t"dit ""oui"""')).toEqual([["Ligne 1\nLigne 2", "x"], ["a\tb", 'dit "oui"']]);
  });
  it("reconnaît un vrai tableau, pas un texte avec une tabulation", () => {
    expect(looksLikeTable("a\tb\nc\td")).toBe(true);
    expect(looksLikeTable("a\tb", "<table><tr><td>a</td><td>b</td></tr></table>")).toBe(true);
    expect(looksLikeTable("a\tb")).toBe(false);
    expect(looksLikeTable("Une phrase\nsans tabulation")).toBe(false);
    expect(looksLikeTable("\tindenté\n\tcode")).toBe(true); // deux colonnes, la première vide : le tableur aussi
  });
});

describe("code Typst du tableau", () => {
  for (const c of cases.cases) {
    it(c.name, () => expect(tableTypst(c.rows, c.options as TableOptions)).toBe(c.typst));
  }
  it("colorier la case, sa ligne ou sa colonne ; enlever ; l'ancienne grille n'est pas modifiée", () => {
    const size = { rows: 2, cols: 2 }, none: (string | undefined)[][] = [];
    const row = paintCells(none, size, { r: 0, c: 1 }, "row", "#dbeafe");
    expect(row).toEqual([["#dbeafe", "#dbeafe"], [undefined, undefined]]);
    expect(paintCells(row, size, { r: 0, c: 1 }, "col", "#fee2e2")).toEqual([["#dbeafe", "#fee2e2"], [undefined, "#fee2e2"]]);
    expect(paintCells(row, size, { r: 0, c: 1 }, "cell", null)).toEqual([["#dbeafe", undefined], [undefined, undefined]]);
    expect(none).toEqual([]);
  });
  it("texte blanc seulement sur les fonds foncés", () => {
    expect(CELL_COLORS.map(needsWhite)).toEqual([false, false, false, false, false, false, true]);
    expect([needsWhite("#ffffff"), needsWhite("#000000"), needsWhite("rouge")]).toEqual([false, true, false]);
  });
  it("le texte des cellules ne casse jamais le document", () => {
    expect(cellText("  a // b  ")).toBe("a // b");
    expect(cellText("x~y`z")).toBe("x\\~y\\`z");
    expect(tableTypst([], { header: true })).toBe("#table(\n  columns: 1,\n  table.header([]),\n)");
  });
});

describe("formules visuelles", () => {
  it("matrices de toutes tailles, entre parenthèses ou crochets", () => {
    expect(matrixTypst(2, 2)).toBe("mat(\n  a_(11), a_(12);\n  a_(21), a_(22);\n)");
    expect(matrixTypst(1, 3, "[")).toBe('mat(\n  delim: "[",\n  a_(11), a_(12), a_(13);\n)');
    expect(matrixTypst(0, 99).split("\n")).toHaveLength(3); // bornée : 1 ligne, 10 colonnes au plus
  });
  it("dans le texte ou centrée", () => {
    expect(wrapMath(" frac(a, b) ", false)).toBe("$frac(a, b)$");
    expect(wrapMath("x", true)).toBe("$ x $");
    expect(wrapMath("  ", true)).toBe("");
  });
  it("les mots d'exemple des formules suivent la langue ; le reste du code ne change pas", () => {
    const si = MATH_GROUPS.flatMap((g) => g.pieces).find((p) => p.code.includes('"si"'))!.code;
    expect(localPiece(si)).toBe(si);
    setLang("de");
    try {
      expect(localPiece(si)).toBe('f(x) = cases(x "wenn" x >= 0, -x "sonst")');
      expect(localPiece("frac(a, b)")).toBe("frac(a, b)");
      expect(localTpl("= ${Titre}")).toBe("= ${Titel}");
      expect(localTpl("#figure(\n  image(\"${chemin}\"),\n  caption: [${Légende}],\n) <fig:${nom}>${}")).toBe("#figure(\n  image(\"${Pfad}\"),\n  caption: [${Beschriftung}],\n) <fig:${Name}>${}");
    } finally { setLang("fr"); }
  });
  it("chaque bouton a un nom, un aperçu et un code", () => {
    const all = MATH_GROUPS.flatMap((g) => g.pieces);
    expect(all.length).toBeGreaterThan(40);
    for (const p of all) expect(p.label && p.show && p.code, p.label).toBeTruthy();
  });
});
