import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inCategory, items, markup, schemaCode, SCHEMA_CATEGORIES, SCHEMAS, tree } from "./schemas";
import { slashMatches } from "./slash-menu";

/** Difficult texts: each character that has a meaning in Typst. */
const NASTY = ["Prix : 5 $ et 50 % #1 [note] *gras* _x_ @ref <a> // pas un commentaire \\ fin ~ `code`", "- tiret au début", "1. numéro", "= égal", "Été, « guillemets » et \"autres\""];

/** Cases compiled by crates/typhive-core/tests/builders.rs (WRITE_CASES=1 to rewrite them). */
function cases() {
  const out: { name: string; typst: string }[] = [];
  for (const s of SCHEMAS) {
    out.push({ name: `${s.id} (exemple)`, typst: schemaCode(s, s.example.join("\n"))! });
    out.push({ name: `${s.id} (un seul)`, typst: schemaCode(s, "Seul")! });
    out.push({ name: `${s.id} (signes)`, typst: schemaCode(s, s.tree ? [NASTY[0], ...NASTY.slice(1).map((x) => "  " + x)].join("\n") : NASTY.join("\n"), "chaud")! });
    if (!s.tree) out.push({ name: `${s.id} (huit, bleu)`, typst: schemaCode(s, Array.from({ length: 8 }, (_, k) => `Élément ${k + 1}`).join("\n"), "bleu")! });
    else out.push({ name: `${s.id} (profond)`, typst: schemaCode(s, "A\n  B\n    C\n      D\n    E\n  F\nG", "vert")! });
  }
  return { $comment: "Écrit par src/lib/schemas.test.ts (WRITE_CASES=1) : code produit par la fenêtre « Schéma », compilé par tests/builders.rs.", cases: out };
}

describe("schémas façon SmartArt", () => {
  it("chaque schéma a une catégorie connue, un exemple, et un identifiant unique", () => {
    const ids = SCHEMAS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SCHEMAS) { expect(SCHEMA_CATEGORIES).toContain(s.category); expect(s.example.length).toBeGreaterThan(0); }
    for (const c of SCHEMA_CATEGORIES) expect(inCategory(c).length, c).toBeGreaterThan(0);
    expect(inCategory(null)).toHaveLength(SCHEMAS.length);
  });
  it("le texte tapé ne peut pas casser le code", () => {
    expect(markup("5 $ #a [b] *c* _d_ @e <f> // g \\ h")).toBe("5 \\$ \\#a \\[b\\] \\*c\\* \\_d\\_ \\@e \\<f\\> \\/\\/ g \\\\ h");
    expect(markup("- tiret")).toBe("\\- tiret");
    expect(markup("12. fin")).toBe("12\\. fin");
    expect(markup("  Été  ")).toBe("Été");
  });
  it("une ligne par élément ; lignes vides ignorées ; un seul élément garde sa virgule", () => {
    expect(items("a\n\n  b \r\nc")).toEqual(["a", "b", "c"]);
    const blocs = SCHEMAS.find((s) => s.id === "blocs")!;
    expect(schemaCode(blocs, "Un")).toBe("#schema-blocs((\n  [Un],\n))");
    expect(schemaCode(blocs, "Un\nDeux", "bleu")).toBe("#schema-blocs((\n  [Un],\n  [Deux],\n), couleurs: \"bleu\")");
    expect(schemaCode(blocs, "  \n ")).toBeNull();
  });
  it("organigramme : les lignes décalées sont les enfants de la ligne au-dessus", () => {
    const t = tree("Direction\n  A\n    A1\n    A2\n  B\nAutre tête")!;
    expect(t.text).toBe("Direction");
    expect(t.kids.map((k) => k.text)).toEqual(["A", "B", "Autre tête"]);
    expect(t.kids[0]!.kids.map((k) => k.text)).toEqual(["A1", "A2"]);
    expect(tree("Seul\n\tTab")!.kids[0]!.text).toBe("Tab"); // tab = indentation
    const org = SCHEMAS.find((s) => s.tree)!;
    expect(schemaCode(org, "Chef\n  Un\n  Deux")).toBe("#schema-organigramme(([Chef],\n  ([Un],),\n  ([Deux],),\n))");
  });
  it("les cas compilés par le moteur sont à jour", () => {
    const file = new URL("./schemas.cases.json", import.meta.url);
    const now = JSON.stringify(cases(), null, 2) + "\n";
    if (process.env.WRITE_CASES) writeFileSync(file, now);
    expect(readFileSync(file, "utf8")).toBe(now);
  });
  it("le menu « / » propose « Schéma » sous /schema, /smartart, /diagramme", () => {
    for (const q of ["schema", "smartart", "diagramme", "organigramme"]) expect(slashMatches(q).map((i) => i.id), q).toContain("schema");
  });
});

describe("ajout au document", () => {
  it("import ajouté une fois, après les autres, depuis la racine pour un sous-dossier", async () => {
    const { schemasImport, schemaInsert } = await import("./schemas");
    expect(schemasImport("// titre\n#import \"schemas.typ\": *\nTexte", "schema/cycle.typ", "schema-cycle")).toEqual({ at: 34, insert: "#import \"schema/cycle.typ\": schema-cycle\n" });
    expect(schemasImport("#import \"/schema/cycle.typ\": schema-cycle\n", "schema/cycle.typ", "schema-cycle")).toBeNull();
    expect(schemasImport("#import \"schema/cible.typ\": schema-cible\n", "schema/cycle.typ", "schema-cycle")).not.toBeNull();
    expect(schemasImport("#import \"/schemas.typ\": *\n", "schemas.typ", "schema-cycle")).toBeNull();
    expect(schemasImport("Texte", "schemas.typ", "schema-cycle", "chap/un.typ")!.insert).toBe("#import \"/schemas.typ\": *\n");
    expect(schemasImport("Texte", "schema/cycle.typ", "schema-cycle", "chap/un.typ")!.insert).toBe("#import \"/schema/cycle.typ\": schema-cycle\n");
    expect(schemaInsert("#x()", "du texte")).toBe("\n\n#x()\n");
    expect(schemaInsert("#x()", "   ")).toBe("#x()\n");
  });
});

describe("couleurs", () => {
  it("le nuancier montre les couleurs vraiment utilisées par schemas.typ", async () => {
    const { SCHEMA_COLORS, SCHEMA_SWATCHES } = await import("./schemas");
    const typ = readFileSync(new URL("../../crates/typhive-core/src/schemas.typ", import.meta.url), "utf8");
    for (const c of SCHEMA_COLORS) {
      const line = typ.split("\n").find((l) => l.startsWith(`  ${c}: (`))!;
      expect(line, c).toBeTruthy();
      for (const x of SCHEMA_SWATCHES[c]!.colors) expect(line, `${c} ${x}`).toContain(x);
    }
  });
});
