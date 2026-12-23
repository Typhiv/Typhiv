import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { typstLanguage } from "./typst-lang";

function tokens(doc: string): [string, string][] {
  const state = EditorState.create({ doc, extensions: [typstLanguage] });
  const tree = ensureSyntaxTree(state, doc.length, 5000)!;
  const out: [string, string][] = [];
  tree.iterate({ enter: (n) => { if (n.name && n.name !== "Document") out.push([n.name, doc.slice(n.from, n.to)]); } });
  return out;
}
const has = (list: [string, string][], name: string, text: string) => list.some(([n, t]) => n === name && t === text);

describe("langage Typst", () => {
  it("repère titres, commentaires et fonctions", () => {
    const t = tokens('= Titre\n// note\n#set page(width: 10cm)\n#figure(caption: "ok")');
    expect(has(t, "heading", "= Titre")).toBe(true);
    expect(has(t, "comment", "// note")).toBe(true);
    expect(has(t, "keyword", "#set")).toBe(true);
    expect(has(t, "func", "#figure")).toBe(true);
    expect(has(t, "string", '"ok"')).toBe(true);
  });
  it("gère les formules, y compris sur plusieurs lignes", () => {
    const t = tokens("avant $x^2$ puis\n$ a + b\n  = c $\naprès");
    expect(t.filter(([n]) => n === "math").length).toBeGreaterThanOrEqual(3);
    expect(has(t, "heading", "après")).toBe(false);
  });
  it("gère les commentaires bloc sur plusieurs lignes", () => {
    const t = tokens("a /* un\ndeux */ b #let x = 1");
    expect(t.filter(([n]) => n === "comment").length).toBe(2);
    expect(has(t, "keyword", "#let")).toBe(true);
  });
  it("gère gras, italique, références, étiquettes, nombres", () => {
    const t = tokens("un *gras* et _italique_ voir @fig:a <fig:a> 12pt");
    expect(has(t, "strong", "*gras*")).toBe(true);
    expect(has(t, "emphasis", "_italique_")).toBe(true);
    expect(has(t, "labelName", "@fig:a")).toBe(true);
    expect(has(t, "labelName", "<fig:a>")).toBe(true);
    expect(has(t, "number", "12pt")).toBe(true);
  });
  it("n'italicise pas snake_case_mot", () => {
    expect(tokens("mon_nom_de_variable").some(([n]) => n === "emphasis")).toBe(false);
  });
  it("un titre n'est reconnu qu'en début de ligne", () => {
    expect(tokens("a = b").some(([n]) => n === "heading")).toBe(false);
  });
});

// À l'intérieur du code, Typst refuse le « # » : les mots doivent être reconnus sans lui (signalé par l'utilisateur, 23.12.2026).
describe("code Typst sans #", () => {
  const plain = (t: [string, string][], text: string) => expect(t.some(([, x]) => x === text), text).toBe(false);

  it("l'exemple du carnet de chants : chaque mot a sa couleur", () => {
    const t = tokens(`#let etiquette-de-page = context {
  let info = info-etiquette(here().page())
  if info != none {
    if info.a-gauche {
      place(top + left, dx: marge-gauche, dy: 12pt, info.etiq)
    } else {
      place(top + right, dx: -(largeur - 3), info.etiq)
    }
  }
}

// Couverture
Texte normal : if, let et else restent du texte, 1 fois.`);
    expect(t.filter(([n]) => n === "keyword").map(([, x]) => x)).toEqual(["#let", "context", "let", "if", "if", "else"]);
    expect(t.filter(([n]) => n === "func").map(([, x]) => x)).toEqual(["info-etiquette", "here", "page", "place", "place"]);
    expect(t.filter(([n]) => n === "number").map(([, x]) => x)).toEqual(["none", "12pt", "3", "1"]);
    expect(has(t, "comment", "// Couverture")).toBe(true);
    for (const x of ["info", "a-gauche", "marge-gauche", "dx"]) plain(t, x);
  });
  it("le texte entre crochets redevient du texte, et le code reprend après", () => {
    const t = tokens("#let f(x) = {\n  let a = [Il dit if et *gras* [entre] #x puis]\n  return a\n}\nreturn normal");
    expect(t.filter(([n]) => n === "keyword").map(([, x]) => x)).toEqual(["#let", "let", "return"]);
    expect(has(t, "strong", "*gras*")).toBe(true);
    expect(has(t, "func", "#x")).toBe(true);
    expect(has(t, "func", "f")).toBe(true);
  });
  it("sur une ligne de texte, le code s'arrête au bon endroit", () => {
    for (const doc of ["#if a [oui] else [non] let if", "#for x in (1, 2) [#x] let if", "#text(red)[bon] let if", "#context here().page() let if", "#f(1).let let if", "#(1 + 2) let if", "#let x = 1; let if", "#x let if", "$x$ let if", "#let x = 1\nlet if", "#set text(red)\n\nlet if", "#show: f\nlet if", '#import "a.typ": *\nlet if']) {
      const t = tokens(doc);
      expect(t.some(([n, x]) => n === "keyword" && (x === "let" || x === "if")), doc).toBe(false);
    }
  });
  it("une instruction qui continue à la ligne suivante reste du code", () => {
    expect(has(tokens("#let x =\n  context 1"), "keyword", "context")).toBe(true);
    expect(has(tokens("#if a {\n}\nelse if b {\n}"), "keyword", "if")).toBe(true);
    expect(has(tokens("#let f = x =>\n  if x { 1 }"), "keyword", "if")).toBe(true);
    expect(has(tokens('#let s = "un\ndeux if"\n= Titre'), "heading", "= Titre")).toBe(true);
    expect(tokens('#let s = {\n  "un\nif deux"\n}').some(([n, x]) => n === "keyword" && x === "if")).toBe(false);
  });
  it("une accolade oubliée ne change pas les couleurs jusqu'à la fin du fichier", () => {
    const t = tokens("#let f(x) = {\n  if x { 1\n\n#let g = 2\nif texte");
    expect(t.filter(([n]) => n === "keyword").map(([, x]) => x)).toEqual(["#let", "if", "#let"]);
  });
  it("paroles entre accents graves, adresses et signes protégés", () => {
    const t = tokens('#chant("Titre", ```\nlet if {\n```)\nVoir https://a.ch/x puis #f[http://b.ch] let \\#if');
    expect(t.some(([n]) => n === "keyword" || n === "comment")).toBe(false);
    expect(has(t, "string", '"Titre"')).toBe(true);
    expect(has(t, "func", "#f")).toBe(true);
  });
});

// Blocs ```langage : le code est coloré avec les couleurs de l'aperçu (thème « Typst Light » de Typst).
// Noms des jetons : rawKeyword (rouge), rawConstant (framboise), rawString (vert), rawEscape (bleu-vert),
// rawComment (gris), rawFunc (bleu) ; sans couleur = null (noms de variables, ponctuation).
describe("blocs de code ```langage", () => {
  const C = [
    "Avant le code.",
    "```C",
    "#include <stdio.h>",
    "#define LED_PIN GPIO_PIN_5",
    "/* plusieurs",
    "   lignes */",
    "int main(void) {",
    '  printf("Bonjour %d\\n", 42); // affiche',
    "  uint8_t val = (GPIOD->IDR >> n) & 0x01;",
    "  GPIOA->ODR |= (1 << 0);",
    "  return 0;",
    "}",
    "```",
    "= Titre après",
  ].join("\n");

  it("C (majuscule acceptée) : comme dans l'aperçu, mot par mot", () => {
    const t = tokens(C);
    // rouge : mots-clés, préprocesseur, types de base, opérateurs
    expect(has(t, "rawKeyword", "#include")).toBe(true);
    expect(has(t, "rawKeyword", "#define")).toBe(true);
    expect(has(t, "rawKeyword", "int")).toBe(true);
    expect(has(t, "rawKeyword", "void")).toBe(true);
    expect(has(t, "rawKeyword", "return")).toBe(true);
    expect(has(t, "rawKeyword", ">>")).toBe(true);
    expect(has(t, "rawKeyword", "&")).toBe(true);
    expect(has(t, "rawKeyword", "|=")).toBe(true);
    expect(has(t, "rawKeyword", "<<")).toBe(true);
    expect(has(t, "rawKeyword", "=")).toBe(true);
    // bleu : fonctions, types de bibliothèque, nom d'un #define
    expect(has(t, "rawFunc", "main")).toBe(true);
    expect(has(t, "rawFunc", "printf")).toBe(true);
    expect(has(t, "rawFunc", "uint8_t")).toBe(true);
    expect(has(t, "rawFunc", "LED_PIN")).toBe(true);
    // vert : chaînes (et le fichier d'un #include), avec le \n à part
    expect(has(t, "rawString", "<stdio.h>")).toBe(true);
    expect(has(t, "rawString", '"Bonjour %d')).toBe(true);
    expect(has(t, "rawEscape", "\\n")).toBe(true);
    expect(has(t, "rawString", '"')).toBe(true);
    // framboise : nombres
    expect(has(t, "rawConstant", "42")).toBe(true);
    expect(has(t, "rawConstant", "0x01")).toBe(true);
    // gris : commentaires
    expect(has(t, "rawComment", "// affiche")).toBe(true);
    expect(has(t, "rawComment", "/* plusieurs")).toBe(true);
    expect(has(t, "rawComment", "   lignes */")).toBe(true);
    // sans couleur : variables et flèche ->
    for (const plain of ["val", "GPIOD", "IDR", "GPIOA", "ODR", "n", "->"]) {
      expect(t.some(([, x]) => x === plain), plain).toBe(false);
    }
  });

  it("le bloc se ferme bien : le Typst qui suit redevient du Typst", () => {
    const t = tokens(C);
    expect(has(t, "heading", "= Titre après")).toBe(true);
    // et le #include du code n'est pas pris pour une fonction Typst
    expect(t.some(([n, x]) => n === "func" && x.startsWith("#"))).toBe(false);
  });

  it("un commentaire non fermé ne déborde pas après la fin du bloc", () => {
    const t = tokens("```c\n/* oublié\n```\n= Titre");
    expect(has(t, "heading", "= Titre")).toBe(true);
  });

  it("une chaîne non fermée ne déborde ni sur la ligne suivante ni après le bloc", () => {
    const t = tokens('```c\nchar *s = "oublié\nreturn 1;\n```\n= Titre');
    expect(has(t, "rawKeyword", "return")).toBe(true);
    expect(has(t, "heading", "= Titre")).toBe(true);
  });

  it("bloc sur une seule ligne : ```c int x = 1;``` puis du texte normal", () => {
    const t = tokens("voir ```c int x = 1;``` et *gras*");
    expect(has(t, "rawKeyword", "int")).toBe(true);
    expect(has(t, "rawConstant", "1")).toBe(true);
    expect(has(t, "strong", "*gras*")).toBe(true);
  });

  it("quatre accents graves : un ``` à l'intérieur ne ferme pas le bloc", () => {
    const t = tokens("````py\nx = '```'\nreturn\n````\n= Après");
    expect(has(t, "rawKeyword", "return")).toBe(true);
    expect(has(t, "heading", "= Après")).toBe(true);
  });

  it("Python : def, chaînes, commentaires #, True/None, fonctions intégrées", () => {
    const t = tokens("```python\ndef carre(x):\n    # au carré\n    print('ok')\n    return x * x if x else None\n```");
    expect(has(t, "rawKeyword", "def")).toBe(true);
    expect(has(t, "rawFunc", "carre")).toBe(true);
    expect(has(t, "rawFunc", "print")).toBe(true);
    expect(has(t, "rawString", "'ok'")).toBe(true);
    expect(has(t, "rawComment", "# au carré")).toBe(true);
    expect(has(t, "rawKeyword", "None")).toBe(true);
  });

  it("Rust : 'a n'ouvre pas une chaîne, macros, types", () => {
    const t = tokens("```rust\nfn f<'a>(s: &'a str) -> Option<u8> { println!(\"ok\"); let c = 'x'; }\n```");
    expect(has(t, "rawKeyword", "fn")).toBe(true);
    expect(has(t, "rawKeyword", "str")).toBe(true);
    expect(has(t, "rawFunc", "Option")).toBe(true);
    expect(has(t, "rawFunc", "println")).toBe(true);
    expect(has(t, "rawString", '"ok"')).toBe(true);
    expect(has(t, "rawString", "'x'")).toBe(true);
    expect(has(t, "rawKeyword", "let")).toBe(true);
  });

  it("SQL : mots-clés en majuscules ou minuscules", () => {
    const t = tokens("```sql\nSELECT nom FROM eleves where age > 18; -- majeurs\n```");
    expect(has(t, "rawKeyword", "SELECT")).toBe(true);
    expect(has(t, "rawKeyword", "where")).toBe(true);
    expect(has(t, "rawComment", "-- majeurs")).toBe(true);
  });

  it("langage inconnu ou absent : couleur unie, comme avant", () => {
    for (const doc of ["```\nint x = 1;\n```", "```inconnu\nint x = 1;\n```"]) {
      const t = tokens(doc);
      expect(t.some(([n]) => n.startsWith("raw"))).toBe(false);
      expect(t.some(([n, x]) => n === "monospace" && x.includes("int x"))).toBe(true);
    }
  });

  it("un `code` en ligne reste comme avant", () => {
    expect(has(tokens("le `x = 1` ici"), "monospace", "`x = 1`")).toBe(true);
  });

  it("tous les langages annoncés sont reconnus et colorent au moins un mot-clé", () => {
    const samples: Record<string, string> = {
      cpp: "class A {};", java: "public class A {}", js: "const a = 1;", ts: "interface A {}", go: "func main() {}",
      sh: "if true; then echo hi; fi", kotlin: "fun main() {}", swift: "func f() {}", php: "function f() {}", cs: "public class A {}",
    };
    for (const [lang, code] of Object.entries(samples)) {
      const t = tokens("```" + lang + "\n" + code + "\n```");
      expect(t.some(([n]) => n === "rawKeyword"), lang).toBe(true);
    }
  });

  it("thème clair : exactement les couleurs du thème « Typst Light » de l'aperçu", () => {
    // Recopiées de typst-library 0.15.1, src/text/raw.rs (RAW_THEME) : à revoir si Typst change de thème.
    const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
    const light = css.slice(css.indexOf(':root[data-theme="light"]'));
    const want = { "--raw-kw": "#d73948", "--raw-const": "#b60157", "--raw-str": "#198810", "--raw-esc": "#1d6c76", "--raw-com": "#74747c", "--raw-fn": "#4b69c6" };
    for (const [v, color] of Object.entries(want)) {
      expect(light.slice(0, light.indexOf("}")), v).toContain(`${v}: ${color};`);
    }
    // et chaque couleur est bien reliée à sa classe
    for (const cls of ["kw", "const", "str", "esc", "com", "fn"]) {
      expect(css).toMatch(new RegExp(`\\.tok-raw-${cls} \\{ color: var\\(--raw-${cls}\\); \\}`));
    }
  });
});

describe("liste de propositions (autocomplétion)", () => {
  it("un chemin trop long passe à la ligne au lieu d'être caché, et la liste ne dépasse jamais la fenêtre", () => {
    const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
    const rule = (sel: string) => { const i = css.indexOf(sel + " {"); expect(i, sel).toBeGreaterThan(-1); return css.slice(i, css.indexOf("}", i)); };
    const label = rule(".cm-tooltip-autocomplete .cm-completionLabel");
    expect(label).not.toContain("nowrap");
    expect(label).not.toContain("ellipsis");
    expect(label).toContain("overflow-wrap: anywhere");
    expect(rule(".cm-tooltip-autocomplete > ul")).toContain("max-width: min(520px, calc(100vw - 24px))");
    // Posée au-dessus de toute la fenêtre (pas coupée par le bord de la zone de code ni cachée par l'aperçu).
    const editor = readFileSync(new URL("../components/Editor.tsx", import.meta.url), "utf8");
    expect(editor).toContain("tooltips({ parent: document.body })");
  });
});
