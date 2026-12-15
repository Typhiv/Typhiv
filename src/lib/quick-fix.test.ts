// Les cas viennent de quick-fix.cases.json : chaque erreur et chaque résultat y sont vérifiés par le vrai Typst (tests/quick_fix.rs).
import { describe, expect, it } from "vitest";
import type { Diag } from "../api";
import cases from "./quick-fix.cases.json";
import { applyEdits, distance, dollars, nearest, offsetAt, quickFixes, type FixContext } from "./quick-fix";

const ctx: FixContext = { path: "main.typ", files: ["main.typ", "img/logo.svg", "chap/intro.typ", "refs.bib"], labels: ["intro", "fig:chat", "fig:logoo"], names: ["prix"] };
const diag = (d: Partial<Diag>): Diag => ({ severity: "error", file: "main.typ", line: 1, column: 1, end_line: 1, end_column: 1, message: "", hints: [], ...d });

describe("corrections en un clic (hors ligne)", () => {
  it.each(cases.map((c) => [c.before, c] as const))("%j", (_n, c) => {
    const fixes = quickFixes(c.before, c.diag, ctx);
    expect(fixes[c.pick] && applyEdits(c.before, fixes[c.pick]!.edits)).toBe(c.after);
  });

  it("fichier introuvable : propose aussi de choisir, seulement parmi les fichiers du même genre, le chemin partant du fichier ouvert", () => {
    const text = '#include "entro.typ"';
    const fixes = quickFixes(text, diag({ column: 10, end_column: 21, message: "file not found (searched at C:\\x\\entro.typ)" }), { ...ctx, path: "chap/deux.typ" });
    expect(fixes[0]!.edits[0]!.insert).toBe('"intro.typ"');
    expect(fixes.at(-1)!.pick).toEqual({ files: ["chap/intro.typ", "main.typ"], at: { from: 9, to: 20 } });
  });

  it("rien de sûr à proposer : aucune correction inventée", () => {
    expect(quickFixes("#foo(1)", diag({ column: 2, end_column: 5, message: "unknown variable: qwxzk" }), ctx)).toEqual([]);
    expect(quickFixes("#panic()", diag({ message: "panicked" }), ctx)).toEqual([]);
    expect(quickFixes('#import "@preview/x:1.0.0"', diag({ column: 9, end_column: 27, message: "file not found (searched at …)" }), ctx)).toEqual([]);
    // Une formule avec une commande LaTeX inconnue n'est pas traduite au hasard.
    const t = "$ \\truc{a} $";
    expect(quickFixes(t, diag({ column: 5, end_column: 8, message: "unknown variable: ruc", hints: ['or if you meant to display this as text, try placing it in quotes: `"ruc"`'] }), ctx)).toEqual([]);
  });

  it("une position dépassée (texte modifié depuis) ne fait jamais planter", () => {
    for (const message of ["unclosed delimiter", "unclosed string", "unclosed raw text", "expected expression", "expected comma", "unknown variable: x", "label `<a>` does not exist in the document", "file not found (x)", "unexpected closing bracket"])
      for (const text of ["", "a", "$", "(", "\n\n"]) expect(() => quickFixes(text, diag({ line: 9, column: 40, end_line: 12, end_column: 3, message }), ctx)).not.toThrow();
  });

  it("outils : $ ignorés dans le code et les commentaires, colonnes comptées en caractères, noms proches", () => {
    expect(dollars("a \\$ `$` // $\n```\n$\n```\n/* $ */ https://a$b$")).toHaveLength(2);
    expect(offsetAt("😀a\nbé c", 1, 2)).toBe(2);
    expect(offsetAt("😀a\nbé c", 2, 3)).toBe(6);
    expect(distance("intor", "intro")).toBe(2);
    expect(nearest("txt", ["text", "table"])).toBe("text");
    expect(nearest("h1", ["h", "v"])).toBeNull();
  });
});
