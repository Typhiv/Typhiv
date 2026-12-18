// Bulle des paramètres (comme dans les autres éditeurs) : en tapant `#figure(`, tous les paramètres possibles avec leurs
// types en pastilles, la valeur par défaut et l'aide du paramètre en cours. Le moteur lit tout dans Typst (hors ligne).
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, keymap, showTooltip, ViewPlugin, type Tooltip, type ViewUpdate } from "@codemirror/view";
import type { Signature } from "../api";

/** Famille de couleur d'une pastille de type. */
export function typeKind(t: string): string {
  if (t === "content") return "content";
  if (t === "str" || t.startsWith('"')) return "str";
  if (t === "none" || t === "auto") return "none";
  if (t === "function") return "fn";
  if (["length", "relative", "ratio", "fraction", "angle"].includes(t)) return "len";
  if (t === "int" || t === "float" || /^-?\d/.test(t)) return "num";
  if (t === "bool" || t === "true" || t === "false") return "bool";
  if (t === "color" || t === "gradient" || t === "tiling") return "color";
  return "other";
}

/** Bulle en éléments, sans rien d'autre (testée seule). */
export function sigDom(sig: Signature, doc: Document = document): HTMLElement {
  const el = (tag: string, cls: string, text?: string) => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const chip = (t: string) => el("span", `cm-sig-chip cm-sig-${typeKind(t)}`, t);
  const box = el("div", "cm-sig");
  box.setAttribute("data-no-i18n", "");
  const list = el("div", "cm-sig-list");
  list.appendChild(el("div", "cm-sig-name", `${sig.name}(`));
  sig.params.forEach((p, i) => {
    const row = el("div", "cm-sig-p" + (i === sig.active ? " cm-sig-active" : ""));
    row.appendChild(el("span", "cm-sig-pname", (p.variadic ? ".." : "") + p.name + (p.positional && !p.named ? "" : ":")));
    for (const t of p.types) row.appendChild(chip(t));
    if (p.default !== null && !p.required) row.appendChild(el("span", "cm-sig-def", `= ${p.default}`));
    list.appendChild(row);
  });
  const end = el("div", "cm-sig-name", ")");
  if (sig.returns.length) { end.append(" → "); for (const t of sig.returns) end.appendChild(chip(t)); }
  list.appendChild(end);
  box.appendChild(list);
  const cur = sig.active !== null ? sig.params[sig.active] : undefined;
  const help = cur ? cur.docs : sig.docs;
  if (help || cur) {
    const d = el("div", "cm-sig-doc");
    if (cur) d.appendChild(el("b", "", cur.name));
    if (help) d.append((cur ? " — " : "") + help);
    box.appendChild(d);
  }
  return box;
}

const setSig = StateEffect.define<{ pos: number; sig: Signature } | null>();
const sigField = StateField.define<Tooltip | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setSig)) {
      if (!e.value) return null;
      const { pos, sig } = e.value;
      return {
        pos, above: true, strictSide: false,
        create: () => {
          const dom = sigDom(sig);
          // Le paramètre en cours reste visible dans une longue liste (« text » en a plus de trente).
          return { dom, mount: () => dom.querySelector(".cm-sig-active")?.scrollIntoView({ block: "nearest" }) };
        },
      };
    }
    return v && tr.docChanged ? { ...v, pos: tr.changes.mapPos(v.pos) } : v;
  },
  provide: (f) => showTooltip.from(f),
});

/** À demander seulement si une parenthèse ouverte précède le curseur (pas d'aller-retour inutile vers le moteur). */
export function mayBeInCall(text: string, pos: number): boolean {
  const before = text.slice(Math.max(0, pos - 3000), pos);
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const c = before[i];
    if (c === ")") depth++;
    else if (c === "(") { if (depth === 0) return true; depth--; }
  }
  return false;
}

/** `ask(text, pos)` : signature au curseur, ou null. `on()` : la bulle est permise (réglage « aide au survol », fichier .typ). */
export function signatureHelp(ask: (text: string, pos: number) => Promise<Signature | null>, on: () => boolean): Extension {
  const plugin = ViewPlugin.fromClass(class {
    timer: ReturnType<typeof setTimeout> | undefined;
    seq = 0;
    constructor(readonly view: EditorView) {}
    update(u: ViewUpdate) {
      if (!u.docChanged && !u.selectionSet) return;
      clearTimeout(this.timer);
      const seq = ++this.seq;
      const view = this.view;
      const sel = view.state.selection.main;
      const text = view.state.doc.toString();
      const visible = !!view.state.field(sigField);
      if (!on() || !sel.empty || text.length > 500_000 || !mayBeInCall(text, sel.head)) {
        if (visible) queueMicrotask(() => view.dispatch({ effects: setSig.of(null) }));
        return;
      }
      // Bulle déjà ouverte : on suit vite ; sinon on attend une petite pause dans la frappe.
      this.timer = setTimeout(() => {
        void ask(text, sel.head).catch(() => null).then((sig) => {
          if (seq !== this.seq || view.state.doc.toString() !== text) return;
          view.dispatch({ effects: setSig.of(sig && sig.params.length ? { pos: sel.head, sig } : null) });
        });
      }, visible ? 60 : 150);
    }
    destroy() { clearTimeout(this.timer); }
  });
  return [sigField, plugin, keymap.of([{ key: "Escape", run: (v) => (v.state.field(sigField) ? (v.dispatch({ effects: setSig.of(null) }), true) : false) }])];
}
