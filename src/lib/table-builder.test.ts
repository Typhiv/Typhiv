// Tableaux visuels et collage depuis Excel ; formules visuelles. Le code produit est compilé par tests/builders.rs.
import { describe, expect, it } from "vitest";
import cases from "./table-builder.cases.json";
import { matrixTypst, MATH_GROUPS, wrapMath } from "./math-builder";
import { cellText, looksLikeTable, parseTsv, tableTypst, type TableOptions } from "./table-builder";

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
  it("chaque bouton a un nom, un aperçu et un code", () => {
    const all = MATH_GROUPS.flatMap((g) => g.pieces);
    expect(all.length).toBeGreaterThan(40);
    for (const p of all) expect(p.label && p.show && p.code, p.label).toBeTruthy();
  });
});
