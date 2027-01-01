// Part of a sheet, and table linked to an Excel file. The codes of linked-table.cases.json are compiled by crates/typhive-core/tests/graphiques.rs.
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { refreshedCsv } from "./chart-edit";
import { table } from "./fake-table";
import { linkedTable, tableCsv } from "./linked-table";
import { columnOf, inZone, letter, readZone, WHOLE, writeZone } from "./zone";

describe("zone d'une feuille", () => {
  it("lettres et numéros comme dans Excel", () => {
    for (const [n, s] of [[1, "A"], [26, "Z"], [27, "AA"], [52, "AZ"], [703, "AAA"]] as const) { expect(letter(n)).toBe(s); expect(columnOf(s.toLowerCase())).toBe(n); }
    expect([columnOf(""), columnOf("1"), columnOf("ABCD")]).toEqual([null, null, null]);
  });
  it("lue, écrite, remise à l'endroit", () => {
    for (const s of ["A5:C40", "A:C", "5:40", "B3:", ":C9"]) expect(writeZone(readZone(s))).toBe(s);
    expect(writeZone(readZone("C40:A5"))).toBe("A5:C40");
    for (const s of [null, "", ":", "n'importe quoi"]) expect(readZone(s)).toEqual(WHOLE);
    expect(writeZone(WHOLE)).toBeNull();
    const z = readZone("B2:C4");
    expect([inZone(z, 2, 2), inZone(z, 3, 4), inZone(z, 1, 3), inZone(z, 2, 5), inZone(WHOLE, 99, 999)]).toEqual([true, true, false, false, true]);
  });
});

describe("tableau lié", () => {
  const prices = table(["Produit", "Prix", "Remarque"], ["Vis, M6", 12.5, "a \"b\"\nc"], ["", "", ""], ["Écrou #2", 3, "$5"]);
  prices.rows[0]![1]!.text = "12,50 €";
  it("garde les cellules comme Excel les montre, sans les lignes vides ; les nouveaux chiffres aussi", () => {
    const csv = tableCsv(prices, [0, 1, 2]);
    expect(csv).toBe('Produit,Prix,Remarque\n"Vis, M6","12,50 €","a ""b"" c"\nÉcrou #2,3,$5\n');
    expect(refreshedCsv(["Prix", "Produit"], prices, true)).toEqual({ csv: tableCsv(prices, [1, 0]) });
    expect(refreshedCsv(["Absent"], prices, true)).toEqual({ missing: ["Absent"] });
  });
  it("code : un réglage par ligne, vérifié contre les cas compilés par le moteur", () => {
    const long = table(["N", "Carré"], ...Array.from({ length: 60 }, (_, i) => [i, i * i]));
    const cases = [
      { name: "complet", csv: tableCsv(prices, [0, 1, 2]), typst: linkedTable(prices, { cols: [0, 1, 2], caption: "Prix de 2027 #1", color: "#cfe2f3", stripes: true }, "/donnees/prix.csv", "tab:prix") },
      { name: "simple", csv: tableCsv(prices, [0]), typst: linkedTable(prices, { cols: [0], caption: "", color: null, stripes: false }, "/donnees/prix.csv", "tab:prix") },
      { name: "long, sur plusieurs pages", csv: tableCsv(long, [0, 1]), typst: linkedTable(long, { cols: [0, 1], caption: "Carrés", color: null, stripes: true }, "/donnees/prix.csv", "tab:prix") },
    ];
    const at = "src/lib/linked-table.cases.json";
    if (process.env["ECRIRE_CAS"]) writeFileSync(at, JSON.stringify({ cases }, null, 1) + "\n");
    expect(JSON.parse(readFileSync(at, "utf8"))).toEqual({ cases });
    expect(cases[0]!.typst).toContain("if x in (1,)");
  });
});
