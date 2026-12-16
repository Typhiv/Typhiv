// L'IA répond comme si le projet était en LaTeX (vu avec NVIDIA) ; largeur du panneau.
import { expect, it } from "vitest";
import { otherModel, pickModel, presetById, siblingModel } from "./ai";
import { aboutLatex, latexAdvice } from "./latex-check";
import { sideWidth } from "./side-width";

const say = (text: string) => [{ type: "text" as const, text }];
it("conseils LaTeX repérés jusque dans les explications", () => {
  expect(latexAdvice([], say(String.raw`$P_"charge"$ produira $P_{\text{charge}}$`))).toEqual([String.raw`\text`]);
  expect(latexAdvice([], say("Remplacer par `#section[Intro]`"))).toEqual(["#section"]);
  expect(latexAdvice([], say(String.raw`avec $\alpha$`))).toEqual([String.raw`\alpha`]);
});
it("le Typst correct n'est pas accusé", () => {
  for (const ok of ['`#pagebreak()`, `#text(red)[a]`, $P_"charge"$, `#figure(image("a.png"))`', "de 5 $ à 10 $, ligne \\ suivante", String.raw`C:\sum\data`, "#sectioning"])
    expect(latexAdvice([], say(ok)), ok).toEqual([]);
  // Une fonction du projet peut s'appeler « section ».
  expect(latexAdvice([], say("`#section[Intro]`"), ["section"])).toEqual([]);
});
it("l'utilisateur parle de LaTeX : rien à refaire", () => {
  expect(aboutLatex("convertis ce LaTeX")).toBe(true);
  expect(aboutLatex(String.raw`traduis \frac{a}{b}`)).toBe(true);
  expect(aboutLatex("relis mon rapport")).toBe(false);
});
it("NVIDIA : un PDF joint va au modèle qui voit les images, avec retour au modèle normal s'il refuse", () => {
  const preset = presetById("nvidia");
  const pick = (model: string, files: number, auto = true) => pickModel({ preset, model }, "relis ce PDF", { auto, files });
  expect(pick(preset.model, 1)).toBe(preset.sees);
  expect([pick(preset.model, 0), pick(preset.model, 1, false), pick("z-ai/glm-5.3-flash", 1)]).toEqual([preset.model, preset.model, "z-ai/glm-5.3-flash"]);
  expect(siblingModel(preset, preset.sees!)).toBe(preset.model);
  for (const s of [400, 404, 422, 503]) expect(otherModel(preset, preset.sees!, `x\n--\nHTTP ${s} : refus`)).toBe(preset.model);
  expect(otherModel(preset, preset.sees!, "x\n--\nHTTP 401 : clé")).toBeNull();
});
it("largeur du panneau bornée", () => {
  expect(sideWidth(undefined, 1400)).toBe(300);
  expect(sideWidth(50, 1400)).toBe(240);
  expect(sideWidth(5000, 1400)).toBe(700);
  expect(sideWidth(600, 500)).toBe(300);
  expect(sideWidth("x", 1400)).toBe(300);
});
