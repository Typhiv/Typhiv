// LaTeX repéré dans les réponses de l'IA (lib/latex-check.ts) et passages retrouvés malgré une recopie imparfaite (lib/ai-edits.ts).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiBubbleForTest } from "../panels/AiPanel";
import { applyEdit, locate, looseLine } from "./ai-edits";
import { latexIn, latexInReply, latexQuestion } from "./latex-check";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";

describe("LaTeX dans le code proposé par l'IA", () => {
  it("repère les commandes LaTeX courantes, surtout dans les équations", () => {
    expect(latexIn(String.raw`$ f(x) = \frac{1}{2} \text{si } x \geq 0 $`)).toEqual([String.raw`\frac`, String.raw`\text`, String.raw`\geq`]);
    expect(latexIn(String.raw`\begin{pmatrix} 1 & 2 \end{pmatrix}`)).toEqual([String.raw`\begin`, String.raw`\end`]);
    expect(latexIn(String.raw`$$ \alpha + \beta $$`)).toEqual([String.raw`\alpha`, String.raw`\beta`, "$$"]);
    expect(latexIn(String.raw`\monpaquet{x}`)).toEqual([String.raw`\monpaquet`]); // commande inconnue suivie de { : LaTeX
  });

  it("ne confond pas le Typst valide avec du LaTeX", () => {
    const typst = [
      `$ f(x) = cases(1 & "si" x > 0, 0 & "sinon") $`,
      `$ a &= b \\ c &= d $`, // « \ » seul : retour à la ligne en Typst
      `Prix : 5 \\$ et 6 \\$\\$, un \\* et un \\# échappés.`,
      `#let smiley = "\\u{1F600}"`, // caractère Unicode
      `$ sum_(i=1)^n i = (n(n+1))/2 $ et $ sqrt(x), alpha, RR $`,
      `#raw("a\\tb")`,
    ];
    for (const s of typst) expect(latexIn(s), s).toEqual([]);
  });

  it("dans une réponse : seulement le nouveau texte des fichiers Typst et les blocs Typst", () => {
    const edits = [
      { file: "main.typ", replace: String.raw`$ \frac{a}{b} $` },
      { file: "refs.bib", replace: String.raw`title = {\'Etude de \emph{cas}}` }, // LaTeX normal dans une bibliographie
    ];
    const parts = [
      { type: "text" as const, text: String.raw`En LaTeX on écrirait \sqrt{x}.` }, // explication en texte : pas du code
      { type: "code" as const, lang: "latex", code: String.raw`\sum_{i=1}^n` }, // l'original montré pour comparer
      { type: "code" as const, lang: "typst", code: String.raw`$ \alpha $` },
      { type: "code" as const, lang: "", code: String.raw`$ \cdot $` },
    ];
    expect(latexInReply(edits, parts)).toEqual([String.raw`\frac`, String.raw`\alpha`, String.raw`\cdot`]);
    expect(latexInReply([{ file: "main.typ", replace: `$ "si" x > 0 $` }], [])).toEqual([]);
  });

  it("la demande renvoyée à l'IA cite le LaTeX trouvé et rappelle les règles Typst ; elle est traduite", () => {
    const q = latexQuestion([String.raw`\frac`, String.raw`\text`]);
    expect(q).toContain(String.raw`(\frac, \text)`);
    expect(q).toContain(`entre guillemets ("si")`);
    expect(q).toContain("Maths en Typst"); // nom de la partie des consignes (crates/typhive-core/src/ai.rs)
    for (const k of [
      "Ta réponse contient du LaTeX ({list}), que Typst ne comprend pas.",
      "Refais exactement les mêmes modifications en Typst pur, en suivant l'aide-mémoire « Maths en Typst » : un mot dans une équation entre guillemets (\"si\"), fractions avec / , sqrt(x), lettres grecques sans barre oblique (alpha), mat(…), cases(…).",
      "⚠ Ce code contient du LaTeX ({list}) : Typst ne le comprend pas, il produira des erreurs.",
      "↻ Demander à l'IA de le réécrire en Typst",
    ]) { expect(EN[k], k).toBeTruthy(); expect(DE[k], k).toBeTruthy(); }
  });
});

describe("passage recopié imparfaitement par l'IA", () => {
  // Document français typique : espaces insécables autour de « » et avant « : », apostrophe typographique.
  const doc = "= Introduction\n\nL’étude porte sur «\u00a0la mesure\u00a0»\u00a0: voir plus loin.\n\n\nDeuxième paragraphe.\n= Suite\n";

  it("espaces insécables, guillemets et apostrophes droits, lignes vides oubliées : retrouvé quand même", () => {
    const search = "L'étude porte sur « la mesure » : voir plus loin.\nDeuxième paragraphe.";
    const r = locate(doc, search);
    expect(r).not.toBe("missing");
    const out = applyEdit(doc, { file: "main.typ", search, replace: "Nouveau texte." });
    expect(out.ok && out.text).toBe("= Introduction\n\nNouveau texte.\n= Suite\n");
  });

  it("reste prudent : un passage vraiment différent reste introuvable, et deux endroits possibles ne sont pas devinés", () => {
    expect(locate(doc, "L'étude porte sur la vitesse.")).toBe("missing");
    expect(locate("Bonjour\u00a0!\n\nBonjour !\n", "Bonjour  !")).toBe("ambiguous");
    expect(locate(doc, "\n \n")).toBe("missing");
  });

  it("une recopie exacte garde la priorité (aucun changement de comportement)", () => {
    expect(locate("a\nb\n", "b")).toEqual({ from: 2, to: 3 });
  });

  it("comparaison « à l'œil »", () => {
    expect(looseLine("  «\u00a0Texte\u202f»\u00a0:  l’été…  ")).toBe(`«Texte» : l'été...`);
    expect(looseLine("“citation”")).toBe(`"citation"`);
  });
});

describe("avertissement dans le panneau de l'IA", () => {
  it("s'affiche sous une réponse en LaTeX, avec le bouton pour la faire réécrire", async () => {

    const reply = { role: "assistant" as const, content: "Voici :\n<<<<<<< main.typ\n= Intro\n=======\n= Intro\n$ \\frac{1}{2} $\n>>>>>>>\n" };
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: reply, root: "C:/p", chatId: "c", index: 1, onAsk: () => {} }));
    expect(html).toContain("data-latex-warning");
    expect(html).toContain("\\frac");
    expect(html).toContain("Demander à l&#x27;IA de le réécrire en Typst");
    const ok = { role: "assistant" as const, content: "<<<<<<< main.typ\n= Intro\n=======\n= Intro\n$ 1/2 $\n>>>>>>>\n" };
    expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: ok, root: "C:/p", chatId: "c", index: 1 }))).not.toContain("data-latex-warning");
  });
});
