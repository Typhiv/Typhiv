// « Voir la définition ici » (Alt+F12) : un encart sous la ligne montre le code d'une fonction, d'une étiquette ou le début
// d'un fichier, sans quitter l'endroit où l'on écrit. Rien n'y est modifiable ; Échap le ferme.
import { EditorState, StateEffect, StateField, Prec, type Extension } from "@codemirror/state";
import { Decoration, EditorView, keymap, lineNumbers, WidgetType, type DecorationSet } from "@codemirror/view";
import { t } from "../i18n";
import { typstHighlight, typstLanguage } from "./typst-lang";

export interface Peek { file: string; line: number; /** première ligne montrée */ first: number; text: string; open: () => void }

const MOST = 200;

/**
 * Lignes à montrer pour la définition écrite à la ligne `line` : un `#let` en entier (jusqu'à la fermeture de ses crochets),
 * avec les commentaires juste au-dessus ; sinon (étiquette, fichier) quelques lignes autour.
 */
export function definitionLines(text: string, line: number): { first: number; text: string } {
  const lines = text.split("\n");
  const at = Math.min(Math.max(line, 1), lines.length) - 1;
  const show = (a: number, b: number) => ({ first: a + 1, text: lines.slice(a, b + 1).join("\n") });
  if (!/^\s*#?let\s/.test(lines[at]!)) return show(Math.max(0, at - 2), Math.min(lines.length - 1, at + 7));
  let first = at;
  while (first > 0 && /^\s*\/\//.test(lines[first - 1]!)) first--;
  const start = lines.slice(0, at).reduce((n, l) => n + l.length + 1, 0);
  const end = closing(text, start);
  const last = text.slice(0, end).split("\n").length - 1;
  return show(first, Math.min(last, first + MOST - 1, lines.length - 1));
}

/** Position de la fin de l'instruction commencée à `from` : première fin de ligne hors de tout crochet. */
function closing(text: string, from: number): number {
  const stack: string[] = []; // crochets encore ouverts ; dans « [ » on est dans du texte : un guillemet n'y ouvre rien
  for (let i = from; i < text.length; i++) {
    const c = text[i]!, inText = stack[stack.length - 1] === "[";
    if (c === "\\" && inText) { i++; continue; }
    if (c === "/" && text[i + 1] === "/" && text[i - 1] !== ":") { while (i + 1 < text.length && text[i + 1] !== "\n") i++; continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); if (e < 0) return text.length; i = e + 1; continue; }
    if (c === "`") {
      const fence = /^`+/.exec(text.slice(i))![0];
      if (fence.length === 2) { i++; continue; }
      const e = text.indexOf(fence, i + fence.length);
      if (e < 0) return text.length;
      i = e + fence.length - 1;
      continue;
    }
    if (c === '"' && !inText) { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++; continue; }
    if (c === "(" || c === "{" || c === "[") { if (!inText || c === "[" || /[\w)\]-]$|#$/.test(text.slice(Math.max(0, i - 1), i))) stack.push(c); continue; }
    if (c === ")" || c === "}" || c === "]") {
      const open = c === ")" ? "(" : c === "}" ? "{" : "[";
      if (stack[stack.length - 1] === open) stack.pop();
      continue;
    }
    if (c === "\n" && !stack.length && !/^\s*(else\b|\.[a-z]|[+*/=]\s)/.test(text.slice(i + 1)) && !/(=|=>|[+*,])\s*$/.test(text.slice(from, i))) return i;
  }
  return text.length;
}

export const setPeek = StateEffect.define<(Peek & { at: number }) | null>();

class PeekWidget extends WidgetType {
  constructor(readonly p: Peek) { super(); }
  eq(o: PeekWidget) { return o.p === this.p; }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = "cm-peek";
    box.setAttribute("data-no-i18n", "");
    box.setAttribute("data-testid", "peek");
    const head = document.createElement("div");
    head.className = "cm-peek-head";
    const where = document.createElement("span");
    where.textContent = `${this.p.file} · ${t("Ligne {n}", { n: this.p.line })}`;
    const button = (label: string, title: string, run: () => void) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.title = title;
      b.onmousedown = (e) => e.preventDefault(); // le curseur reste où il est
      b.onclick = run;
      return b;
    };
    const space = document.createElement("span");
    space.style.flex = "1";
    head.append(where, space,
      button(t("Aller voir →"), t("Ouvre le fichier à cet endroit"), () => { closePeek(view); this.p.open(); }),
      button("✕", t("Fermer (Échap)"), () => { closePeek(view); view.focus(); }));
    const body = document.createElement("div");
    body.className = "cm-peek-body";
    const first = this.p.first;
    new EditorView({
      parent: body,
      state: EditorState.create({ doc: this.p.text, extensions: [
        EditorState.readOnly.of(true), EditorView.editable.of(false), lineNumbers({ formatNumber: (n) => String(n + first - 1) }),
        EditorView.lineWrapping, typstLanguage, typstHighlight,
      ] }),
    });
    box.append(head, body);
    return box;
  }
  destroy(dom: HTMLElement) {
    const inner = dom.querySelector<HTMLElement>(".cm-peek-body .cm-editor");
    if (inner) EditorView.findFromDOM(inner)?.destroy();
  }
  ignoreEvent() { return true; }
}

const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(setPeek)) {
      deco = e.value ? Decoration.set([Decoration.widget({ widget: new PeekWidget(e.value), block: true, side: 1 }).range(tr.state.doc.lineAt(e.value.at).to)]) : Decoration.none;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const peekOpen = (v: EditorView) => (v.state.field(field, false)?.size ?? 0) > 0;
export function closePeek(v: EditorView): boolean {
  if (!peekOpen(v)) return false;
  v.dispatch({ effects: setPeek.of(null) });
  return true;
}

/** À ajouter à l'éditeur : l'encart, et Échap pour le fermer. */
export const peekExtension: Extension = [field, Prec.highest(keymap.of([{ key: "Escape", run: closePeek }]))];
