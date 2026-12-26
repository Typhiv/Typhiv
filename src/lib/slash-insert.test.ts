// "Insert" in the "Formatting" panel: the whole "/" menu is there, and what is placed compiles (tests/builders.rs reads the same cases).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Text } from "@codemirror/state";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { itemTitle, placeItem, slashOpeners } from "../actions";
import { FormatPanel } from "../panels/FormatPanel";
import type { Project } from "../store";
import { wantsHint } from "./slash-hint";
import { SLASH_ITEMS, slashMatches } from "./slash-menu";

/** Result written in the document, fields left with their name. */
function result(id: string, before: string, selected: string, after: string) {
  const how = placeItem(SLASH_ITEMS.find((i) => i.id === id)!, before, selected, after);
  if ("snippet" in how) return before + how.snippet.replace(/\$\{([^}]*)\}/g, "$1") + after;
  return before + how.around[0] + selected + how.around[1] + after;
}

describe("section « Insérer »", () => {
  // Items that already have a button higher up in the panel.
  const ELSEWHERE = ["h1", "h2", "h3", "ul", "ol", "note", "quote", "link", "page"];
  it("chaque élément du menu « / » a son bouton", () => {
    expect(SLASH_ITEMS.filter((i) => !i.group).map((i) => i.id).sort()).toEqual([...ELSEWHERE].sort());
    const html = renderToStaticMarkup(createElement(FormatPanel, { project: { root: "R" } as Project }));
    for (const i of SLASH_ITEMS.filter((x) => x.group)) { expect(html, i.id).toContain(`>${i.label}</span>`); expect(i.sample && i.hint, i.id).toBeTruthy(); }
  });
  it("un élément sans modèle ouvre une fenêtre", () => {
    const open = slashOpeners("R", () => "main.typ");
    for (const i of SLASH_ITEMS) if (!i.tpl) expect(open[i.id], i.id).toBeTypeOf("function");
  });
  it("la bulle donne un raccourci qui trouve bien l'élément", () => {
    for (const i of SLASH_ITEMS.filter((x) => x.group)) expect(slashMatches(/\/([^)]+)\)$/.exec(itemTitle(i))![1]!).map((x) => x.id), i.id).toContain(i.id);
    expect(slashMatches("diapo")[0]!.id).toBe("slide");
  });
  it("le texte sélectionné n'est jamais effacé, et un bloc a sa propre ligne", () => {
    for (const i of SLASH_ITEMS.filter((x) => x.tpl)) for (const [b, a] of [["", ""], ["Avant ", " après"]] as const) expect(result(i.id, b, "Mon texte", a), i.id).toContain("Mon texte");
    expect(result("box", "", "Mon texte", "")).toBe("#rect(inset: 8pt, radius: 4pt, stroke: 0.5pt)[Mon texte]");
    expect(result("slide", "Avant", "", "après")).toBe("Avant\n\n#pagebreak(weak: true)\n= Titre\n\n- Premier point\n\naprès");
    expect(result("inline", "Avant ", "", " après")).toBe("Avant $x$ après");
  });
  it("cas compilés par le moteur", () => {
    const cases = SLASH_ITEMS.filter((i) => i.tpl).flatMap((i) => [["", "", ""], ["Avant ", "", " après"], ["Avant ", "Mon texte", " après"]].map(([b, s, a], n) => ({ name: `${i.id} ${n + 1}`, typst: result(i.id, b!, s!, a!) })));
    const file = "src/lib/slash-menu.cases.json", text = JSON.stringify({ cases }, null, 1) + "\n";
    if (process.env.ECRIRE_CAS || !existsSync(file)) writeFileSync(file, text);
    expect(readFileSync(file, "utf8").replace(/\r\n/g, "\n")).toBe(text);
  });
});

describe("rappel gris sur une ligne vide", () => {
  const at = (s: string) => { const pos = s.indexOf("|"); return wantsHint(Text.of(s.replace("|", "").split("\n")), pos); };
  it("dans le texte seulement", () => {
    for (const s of ["|", "= Titre\n|", "Texte.\n\n|\n\nSuite", "#let a = 1\n|", "#figure(\n  image(\"a.png\"),\n)\n|", "Prix (\n\"(\"\n)\n|", "```python\nx = (\n```\n|"]) expect(at(s), s).toBe(true);
  });
  it("jamais au milieu du code, d'une formule ou d'une ligne écrite", () => {
    for (const s of ["Texte|", "#let f(x) = {\n  let y = 1\n|\n}", "#figure(\n|\n)", "#show heading: it => {\n  text(red)\n\n|", "$ x +\n|\n$", "```python\nx = 1\n|\n```"]) expect(at(s), s).toBe(false);
  });
});
