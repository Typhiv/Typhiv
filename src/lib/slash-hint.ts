// On an empty line, a grey text reminds of the "/" menu: without it, one had to know it to use it.
import { RangeSetBuilder, type Extension, type Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { t } from "../i18n";
import { insideMath } from "./symbols";

/** Empty line where text is written: not in a formula, nor inside a code block or function arguments. */
export function wantsHint(doc: Text, pos: number): boolean {
  const line = doc.lineAt(pos);
  if (line.text.trim()) return false;
  let lines: string[] = [], fence = false;
  for (let n = Math.max(1, line.number - 400); n < line.number; n++) {
    const text = doc.line(n).text;
    if ((text.match(/```/g)?.length ?? 0) % 2 === 1) { fence = !fence; continue; }
    if (fence) continue;
    if (/^[^\s)}\]]/.test(text)) lines = []; // new passage: first line without indentation
    lines.push(text);
  }
  if (fence) return false;
  const passage = lines.join("\n");
  const code = passage.replace(/"(?:\\.|[^"\\])*"/g, "").replace(/\/\/.*$/gm, "");
  const open = (a: string, b: string) => code.split(a).length > code.split(b).length;
  return !open("{", "}") && !open("(", ")") && !insideMath(passage);
}

class Hint extends WidgetType {
  toDOM() {
    const s = document.createElement("span");
    s.className = "cm-slash-hint";
    s.setAttribute("aria-hidden", "true");
    s.textContent = t("Tapez / pour insérer un tableau, une image, une vidéo, une diapositive…");
    return s;
  }
  eq() { return true; }
  ignoreEvent() { return false; }
}

export function slashHint(on: () => boolean): Extension {
  const draw = (v: EditorView): DecorationSet => {
    const b = new RangeSetBuilder<Decoration>(), s = v.state.selection.main;
    if (on() && v.hasFocus && !v.composing && s.empty && v.state.selection.ranges.length === 1 && wantsHint(v.state.doc, s.head)) b.add(s.head, s.head, Decoration.widget({ widget: new Hint(), side: 1 }));
    return b.finish();
  };
  return [
    ViewPlugin.fromClass(class {
      deco: DecorationSet;
      constructor(v: EditorView) { this.deco = draw(v); }
      update(u: ViewUpdate) { if (u.docChanged || u.selectionSet || u.focusChanged) this.deco = draw(u.view); }
    }, { decorations: (p) => p.deco }),
    EditorView.baseTheme({ ".cm-slash-hint": { color: "var(--color-dim)", opacity: "0.6", pointerEvents: "none", display: "inline-block", width: "0", whiteSpace: "nowrap", overflow: "visible" } }),
  ];
}
