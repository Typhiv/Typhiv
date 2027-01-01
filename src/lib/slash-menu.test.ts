import { describe, expect, it } from "vitest";
import { SLASH_ITEMS, slashAt, slashMatches } from "./slash-menu";

describe("menu « / »", () => {
  it("s'ouvre en début de ligne ou après une espace, dans le texte", () => {
    expect(slashAt("/")).toEqual({ from: 0, query: "" });
    expect(slashAt("Voici /tab")).toEqual({ from: 6, query: "tab" });
    expect(slashAt("  /for")).toEqual({ from: 2, query: "for" });
  });
  it("jamais au milieu d'un mot, d'une formule, d'une chaîne, d'un commentaire ou du code", () => {
    for (const l of ["80 km/h", "et/ou", "$ a /", "#image(\"assets /", "// note /", "#let x = 1 /", "#figure(image(\"a.png\") /", "https://site.ch/"])
      expect(slashAt(l), l).toBeNull();
  });
  it("trouve par le début d'un mot, sans accents, en français ou par mot-clé", () => {
    expect(slashMatches("tab").map((i) => i.id)).toEqual(["table", "linked", "toc"]); // "table des matières"
    expect(slashMatches("formu").map((i) => i.id)).toEqual(["math", "inline", "block"]);
    expect(slashMatches("equation").map((i) => i.id)).toContain("block");
    expect(slashMatches("excel").map((i) => i.id)).toEqual(["linked", "table", "chart"]);
    expect(slashMatches("graphique")[0]!.id).toBe("chart"); // not "Schéma", which has the same keyword
    expect(slashMatches("")).toHaveLength(SLASH_ITEMS.length);
    expect(slashMatches("zzz")).toEqual([]);
  });
  it("chaque modèle a des cases bien fermées ; tableau, formule et diapositive toute faite ouvrent une fenêtre", () => {
    for (const i of SLASH_ITEMS) if (i.tpl) expect((i.tpl.match(/\$\{/g) ?? []).length, i.id).toBeLessThanOrEqual((i.tpl.match(/\}/g) ?? []).length);
    expect(SLASH_ITEMS.filter((i) => !i.tpl).map((i) => i.id)).toEqual(["table", "linked", "video", "math", "textbox", "schema", "chart", "gloss", "biblio"]);
  });
});
