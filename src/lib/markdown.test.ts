import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("markdown", () => {
  it("titres, gras, italique, code", () => {
    const h = renderMarkdown("# Titre\n\nUn **gras**, un *italique* et du `code`.");
    expect(h).toContain("<h1>Titre</h1>");
    expect(h).toContain("<strong>gras</strong>");
    expect(h).toContain("<em>italique</em>");
    expect(h).toContain("<code>code</code>");
  });
  it("échappe le HTML", () => {
    expect(renderMarkdown("<script>alert(1)</script>")).not.toContain("<script>");
    expect(renderMarkdown("[x](javascript:alert(1))")).not.toContain("href");
  });
  it("listes, tableaux, blocs de code", () => {
    expect(renderMarkdown("- a\n- b")).toContain("<ul><li");
    expect(renderMarkdown("1. a\n2. b")).toContain("<ol>");
    expect(renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<td>1</td>");
    expect(renderMarkdown("```\n<b>\n```")).toContain("&lt;b&gt;");
  });
});

describe("adresses web dans les réponses de l'IA", () => {
  it("une adresse écrite telle quelle devient un lien cliquable (sans la ponctuation qui la suit)", () => {
    const h = renderMarkdown("Voir https://typst.app/docs/reference/model/table/. Et (https://typst.app/universe) !");
    expect(h).toContain('<a href="https://typst.app/docs/reference/model/table/" data-ext="1">https://typst.app/docs/reference/model/table/</a>.');
    expect(h).toContain('(<a href="https://typst.app/universe" data-ext="1">https://typst.app/universe</a>)');
  });
  it("un lien [texte](adresse) n'est pas doublé, et une adresse dans du code reste du code", () => {
    const h = renderMarkdown("[la doc](https://typst.app/docs) et `https://exemple.org`");
    expect(h.match(/<a /g)?.length).toBe(1);
    expect(h).toContain("<code>https://exemple.org</code>");
  });
  it("rien de dangereux ne passe", () => {
    const h = renderMarkdown('https://x.org/"onmouseover="alert(1) et javascript:alert(1)');
    expect(h).not.toContain('"onmouseover');
    expect(h).not.toContain('href="javascript');
  });
});
