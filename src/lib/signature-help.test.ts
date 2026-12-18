// Bulle des paramètres : pastilles, paramètre en cours, aide ; demande au moteur seulement dans un appel.
import { describe, expect, it } from "vitest";
import type { Signature } from "../api";
import { mayBeInCall, sigDom, typeKind } from "./signature-help";

/** Petit document en mémoire : assez pour construire la bulle et la relire en texte. */
class Node_ {
  className = ""; children: (Node_ | string)[] = []; attrs: Record<string, string> = {};
  constructor(public tag: string) {}
  set textContent(t: string) { this.children = [t]; }
  appendChild(n: Node_) { this.children.push(n); return n; }
  append(...n: (Node_ | string)[]) { this.children.push(...n); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  html(): string { return `<${this.tag} class="${this.className}">${this.children.map((c) => (typeof c === "string" ? c : c.html())).join("")}</${this.tag}>`; }
}
const doc = { createElement: (t: string) => new Node_(t) } as unknown as Document;

const FIGURE: Signature = {
  name: "figure", docs: "A figure with an optional caption.", returns: ["content"], active: 1,
  params: [
    { name: "body", types: ["content"], default: null, positional: true, named: false, required: true, variadic: false, docs: "The content of the figure." },
    { name: "caption", types: ["content", "none"], default: "none", positional: false, named: true, required: false, variadic: false, docs: "The figure's caption." },
    { name: "scope", types: ['"column"', '"parent"'], default: '"column"', positional: false, named: true, required: false, variadic: false, docs: "" },
  ],
};

describe("bulle des paramètres", () => {
  it("tous les paramètres, leurs types en pastilles de couleur, la valeur par défaut", () => {
    const h = (sigDom(FIGURE, doc) as unknown as Node_).html();
    expect(h).toContain(">figure(<");
    expect(h).toContain('cm-sig-chip cm-sig-content">content<');
    expect(h).toContain('cm-sig-chip cm-sig-none">none<');
    expect(h).toContain('cm-sig-chip cm-sig-str">"column"<');
    expect(h).toContain("= none");
    expect(h).not.toContain("= null");
    expect(h).toMatch(/\) → <span class="cm-sig-chip cm-sig-content">content/);
  });
  it("le paramètre en cours est surligné et son aide est dessous ; sinon l'aide de la fonction", () => {
    const h = (sigDom(FIGURE, doc) as unknown as Node_).html();
    expect(h).toMatch(/cm-sig-p cm-sig-active"><span class="cm-sig-pname">caption:/);
    expect(h).toContain("<b class=\"\">caption</b> — The figure's caption.");
    const none = (sigDom({ ...FIGURE, active: null }, doc) as unknown as Node_).html();
    expect(none).toContain("A figure with an optional caption.");
    expect(none).not.toContain("cm-sig-active");
  });
  it("familles de couleur", () => {
    expect(["content", "str", '"x"', "none", "auto", "function", "length", "int", "1.5", "bool", "color", "dictionary"].map(typeKind))
      .toEqual(["content", "str", "str", "none", "none", "fn", "len", "num", "num", "bool", "color", "other"]);
  });
  it("le moteur n'est interrogé que si une parenthèse est ouverte avant le curseur", () => {
    const at = (s: string) => mayBeInCall(s.replace("|", ""), s.indexOf("|"));
    expect(at("#figure(|")).toBe(true);
    expect(at("#figure(image(\"a\"), |")).toBe(true);
    expect(at("#figure(image(\"a\"))|")).toBe(false);
    expect(at("Du texte | simple")).toBe(false);
    expect(at("(a) (b) |")).toBe(false);
  });
});
