// Compilation error written at the end of its line, in addition to the underlining.
import { RangeSetBuilder, StateEffect, StateField, type Extension, type Text } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";

export interface LineError { line: number; text: string }

/** A single sentence per line: the first error, and the number of others. Errors whose line no longer exists: ignored. */
export function perLine(list: LineError[], lines: number): { line: number; text: string; more: number }[] {
  const by = new Map<number, { line: number; text: string; more: number }>();
  for (const e of list) {
    if (e.line < 1 || e.line > lines) continue;
    const seen = by.get(e.line);
    if (seen) seen.more++;
    else by.set(e.line, { line: e.line, text: e.text.split("\n")[0]!, more: 0 });
  }
  return [...by.values()].sort((a, b) => a.line - b.line);
}

class ErrorText extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(o: ErrorText) { return o.text === this.text; }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-line-error";
    el.setAttribute("aria-hidden", "true"); // already read by the tooltip and the list of problems
    el.textContent = this.text;
    return el;
  }
  ignoreEvent() { return false; }
}

export const setLineErrors = StateEffect.define<LineError[]>();

function build(doc: Text, list: LineError[]): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const e of perLine(list, doc.lines)) {
    const at = doc.line(e.line).to;
    b.add(at, at, Decoration.widget({ widget: new ErrorText(e.text + (e.more ? ` (+${e.more})` : "")), side: 1 }));
  }
  return b.finish();
}

export const lineErrors: Extension = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(d, tr) {
    for (const e of tr.effects) if (e.is(setLineErrors)) return build(tr.state.doc, e.value);
    return d.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});
