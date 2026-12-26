// Display of the next edits (lib/next-edit.ts): grey text, Tab to accept, Alt+Enter for all, Esc to reject.
// The computation waits for a pause in typing and never starts a compilation.
import { Annotation, Prec, StateEffect, StateField, type EditorState, type Extension, type Range, type Transaction, type TransactionSpec } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { t } from "../i18n";
import { aiQuestion, nextRepeats, readAi, type LineEdit, type Target } from "./next-edit";

/** Pause before searching (without AI), then extra pause before asking the AI. */
export const PAUSE = 350, AI_PAUSE = 900;
/** Beyond this, the place is far: the first Tab goes there, the next one accepts. */
const NEAR = 8;

export interface Shown { key: string; targets: Target[] }
export const showNext = StateEffect.define<Shown | null>();
const accepting = Annotation.define<boolean>();
const refuseNext = StateEffect.define<string>();
/** Suggestions rejected in this file: they do not come back. */
const refused = StateField.define<string[]>({
  create: () => [],
  update: (l, tr) => tr.effects.reduce((x, e) => (e.is(refuseNext) ? [...x, e.value].slice(-30) : x), l),
});

// ───────────── latest edits ─────────────

/** `pos`: END of the line (its start would lag behind when a line is added right above). */
interface Touch { pos: number; before: string; after: string }

/** Lines touched by this change (previous text); null: something other than an edit of a few lines. */
function touched(tr: Transaction): Map<number, string> | null {
  const out = new Map<number, string>(), doc = tr.startState.doc;
  let plain = true;
  tr.changes.iterChanges((from, to, _a, _b, text) => {
    const l = doc.lineAt(from);
    if (to > l.to || text.lines > 1) plain = false;
    else out.set(l.from, l.text);
  });
  return plain ? out : null;
}

export const trail = StateField.define<Touch[]>({
  create: () => [],
  update(list, tr) {
    if (!tr.docChanged) return list;
    const mine = tr.annotation(accepting) === true;
    // Text received, undo, insertion by a button…: these are not edits to continue.
    if (!mine && !["input", "delete", "move"].some((e) => tr.isUserEvent(e))) return list.length ? [] : list;
    const lines = touched(tr);
    const moved = list.map((x) => ({ ...x, pos: tr.changes.mapPos(x.pos, -1) }));
    if (!lines) return moved;
    if (lines.size > 3 && !mine) return [];
    const again = new Set<number>(), fresh: Touch[] = [];
    for (const [from, text] of [...lines].slice(-2)) {
      const i = list.findIndex((x) => x.pos === from + text.length), now = tr.state.doc.lineAt(tr.changes.mapPos(from, -1));
      if (i >= 0) again.add(i);
      fresh.push({ pos: now.to, before: list[i]?.before ?? text, after: now.text });
    }
    return [...moved.filter((_, i) => !again.has(i)), ...fresh].filter((x) => x.before !== x.after).slice(-6);
  },
});

/** The edits with their current line number. */
export const editsOf = (s: EditorState): LineEdit[] => (s.field(trail, false) ?? []).map((x) => ({ line: s.doc.lineAt(Math.min(x.pos, s.doc.length)).number, before: x.before, after: x.after }));

// ───────────── displayed suggestion ─────────────

export const nextShown = StateField.define<Shown | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(showNext)) return e.value;
    if (!v || !tr.docChanged) return v;
    if (!tr.annotation(accepting)) return null; // the user is typing: the suggestion disappears at once
    const targets = v.targets.slice(1).map((x) => x.map((c) => ({ ...c, from: tr.changes.mapPos(c.from, 1), to: tr.changes.mapPos(c.to, 1) })));
    return targets.length ? { ...v, targets } : null;
  },
  provide: (f) => EditorView.decorations.compute([f, "selection"], (s) => draw(s)),
});

const farOf = (s: EditorState, x: Target) => { const n = s.doc.lineAt(x[0]!.from).number; return Math.abs(n - s.doc.lineAt(s.selection.main.head).number) > NEAR ? n : null; };

/** Accept the first suggestion, or all at once (a single Ctrl+Z undoes them). */
export function acceptNext(s: EditorState, all = false): TransactionSpec | null {
  const v = s.field(nextShown, false);
  if (!v) return null;
  const take = all ? v.targets : v.targets.slice(0, 1);
  const changes = s.changes(take.flat());
  return {
    changes, userEvent: "input.complete", scrollIntoView: !all,
    ...(all ? { effects: showNext.of(null) } : { selection: { anchor: changes.mapPos(v.targets[0]!.at(-1)!.to, 1) } }),
    annotations: [accepting.of(true), isolateHistory.of("full")],
  };
}

class Ghost extends WidgetType {
  constructor(readonly text: string) { super(); }
  override eq(o: Ghost) { return o.text === this.text; }
  toDOM() {
    const s = document.createElement("span");
    s.className = "cm-next-ghost";
    s.setAttribute("data-no-i18n", "");
    s.textContent = this.text;
    return s;
  }
  override ignoreEvent() { return false; }
}

class Chip extends WidgetType {
  constructor(readonly far: number | null, readonly count: number) { super(); }
  override eq(o: Chip) { return o.far === this.far && o.count === this.count; }
  toDOM(view: EditorView) {
    const box = document.createElement("span");
    box.className = "cm-next-chip";
    box.setAttribute("data-next-edit", "");
    box.setAttribute("data-no-i18n", "");
    const add = (label: string, title: string, run: () => void) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.title = title; b.tabIndex = -1;
      b.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); run(); view.focus(); };
      box.append(b);
    };
    add(this.far === null ? "⇥ Tab" : t("→ ligne {n} · Tab", { n: String(this.far) }), this.far === null ? t("Accepter la suite de vos modifications") : t("Aller voir la suite de vos modifications"), () => { takeNext(view); });
    if (this.count > 1) add(t("Toutes ({n})", { n: String(this.count) }), t("Accepter toutes ces modifications (Alt+Entrée) ; Ctrl+Z les annule"), () => { takeAll(view); });
    add("✕", t("Refuser (Échap)"), () => { refuse(view); });
    return box;
  }
  override ignoreEvent() { return true; }
}

function draw(s: EditorState): DecorationSet {
  const v = s.field(nextShown), first = v?.targets[0];
  if (!v || !first) return Decoration.none;
  const far = farOf(s, first), out: Range<Decoration>[] = [];
  if (far === null) for (const c of first) {
    if (c.to > c.from) out.push(Decoration.mark({ class: "cm-next-old" }).range(c.from, c.to));
    if (c.insert) out.push(Decoration.widget({ widget: new Ghost(c.insert), side: 1 }).range(c.to));
  }
  const line = s.doc.lineAt(far === null ? first[0]!.from : s.selection.main.head);
  out.push(Decoration.widget({ widget: new Chip(far, v.targets.length), side: 2 }).range(line.to));
  return Decoration.set(out, true);
}

// ───────────── keys ─────────────

export function takeNext(view: EditorView): boolean {
  const s = view.state, v = s.field(nextShown, false);
  // Text selected: Tab indents the lines, as usual.
  if (!v || s.readOnly || !s.selection.main.empty || completionStatus(s) === "active") return false;
  const first = v.targets[0]!;
  if (farOf(s, first) !== null) {
    view.dispatch({ selection: { anchor: first.at(-1)!.to }, effects: EditorView.scrollIntoView(first[0]!.from, { y: "center" }) });
    return true;
  }
  view.dispatch(acceptNext(s)!);
  return true;
}
export function takeAll(view: EditorView): boolean {
  const spec = view.state.readOnly ? null : acceptNext(view.state, true);
  if (spec) view.dispatch(spec);
  return !!spec;
}
function refuse(view: EditorView): boolean {
  const v = view.state.field(nextShown, false);
  if (!v || completionStatus(view.state) === "active") return false;
  view.dispatch({ effects: [refuseNext.of(v.key), showNext.of(null)] });
  return true;
}

// ───────────── search after a pause ─────────────

export interface NextOptions {
  on: () => boolean;
  /** The AI, if the user enabled it for this; null: never called. `signal`: the user started typing again. */
  ai: () => ((question: string, signal: AbortSignal) => Promise<string>) | null;
}

const watcher = (options: NextOptions) => ViewPlugin.fromClass(class {
  timer: ReturnType<typeof setTimeout> | undefined;
  stop: AbortController | null = null;
  asked = "";
  constructor(readonly view: EditorView) {}
  update(u: ViewUpdate) {
    if (!u.docChanged) return;
    this.cancel();
    if (u.state.field(nextShown) || !u.state.field(trail).length || !options.on()) return;
    this.timer = setTimeout(() => this.look(), PAUSE);
  }
  cancel() { clearTimeout(this.timer); this.stop?.abort(); this.stop = null; }
  destroy() { this.cancel(); }
  look() {
    const { state } = this.view;
    if (!options.on() || this.view.composing || !this.view.hasFocus) return;
    const edits = editsOf(state), found = nextRepeats(state.doc, edits);
    if (found) {
      if (state.field(refused).includes(found.key)) return;
      // "/" also opens the insert menu: after two identical edits, it is the continuation that is expected.
      closeCompletion(this.view);
      this.view.dispatch({ effects: showNext.of(found) });
      return;
    }
    if (options.ai()) this.timer = setTimeout(() => void this.askAi(edits), AI_PAUSE);
  }
  async askAi(edits: LineEdit[]) {
    const run = options.ai(), { doc } = this.view.state, key = JSON.stringify(edits);
    if (!run || key === this.asked || completionStatus(this.view.state) === "active") return;
    const ask = aiQuestion(doc, edits);
    if (!ask) return;
    this.asked = key;
    const stop = this.stop = new AbortController();
    const reply = await run(ask.question, stop.signal).catch(() => "");
    if (stop.signal.aborted || this.view.state.doc !== doc || !options.on() || !options.ai()) return;
    this.stop = null;
    const targets = readAi(reply, doc, ask, edits);
    if (targets.length) this.view.dispatch({ effects: showNext.of({ key, targets }) });
  }
});

export function nextEdit(o: NextOptions): Extension {
  return [
    trail, nextShown, refused, watcher(o),
    Prec.highest(keymap.of([{ key: "Tab", run: takeNext }, { key: "Alt-Enter", run: takeAll }, { key: "Escape", run: refuse }])),
    EditorView.baseTheme({
      ".cm-next-ghost": { color: "var(--color-ok, #2e9e5b)", opacity: "0.75", fontStyle: "italic", whiteSpace: "pre-wrap" },
      ".cm-next-old": { textDecoration: "line-through", opacity: "0.6" },
      ".cm-next-chip": { display: "inline-flex", gap: "3px", marginLeft: "10px", verticalAlign: "middle", fontSize: "11px", fontFamily: "system-ui, sans-serif" },
      ".cm-next-chip button": { border: "1px solid var(--color-line)", background: "var(--color-raise)", color: "var(--color-dim)", borderRadius: "4px", padding: "0 5px", lineHeight: "16px", cursor: "pointer" },
      ".cm-next-chip button:first-child": { color: "var(--color-acc)" },
    }),
  ];
}
