import { describe, expect, it } from "vitest";
import cases from "./latex-math.cases.json";
import { latexMathToTypst } from "./latex-math";

describe("formule LaTeX → Typst, sans IA", () => {
  it.each(cases.map((c) => [c.latex, c.typst]))("%s", (latex, typst) => {
    expect(latexMathToTypst(latex!)).toEqual({ typst, unknown: [] });
  });
  it("une commande inconnue est signalée, jamais devinée", () => {
    expect(latexMathToTypst(String.raw`\macommande{x} + \begin{tikzpicture}a\end{tikzpicture}`).unknown).toEqual(["\\macommande", "\\begin{tikzpicture}"]);
  });
  it("une formule mal fermée ne fait jamais planter", () => {
    for (const s of ["\\frac{a", "\\sqrt", "\\begin{pmatrix} 1", "{", "\\", "x^", "\\left", "\\text", '"a', "\\frac"]) expect(() => latexMathToTypst(s)).not.toThrow();
  });
});
