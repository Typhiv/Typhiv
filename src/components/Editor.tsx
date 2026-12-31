// The code editor (CodeMirror): connects typing, colours, completions, spelling, errors and AI review to the state.
import { useEffect, useRef, useState } from "react";
import { EditorState, Transaction, type Extension } from "@codemirror/state";
import { EditorView, closeHoverTooltips, hoverTooltip, tooltips, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { acceptCompletion, closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap, completionStatus, snippet } from "@codemirror/autocomplete";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { lintGutter, lintKeymap, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { typstHighlight, typstLanguage } from "../lib/typst-lang";
import { highlightExtension, setHighlight, type Highlight } from "../lib/editor-ext";
import { sameText, toLf } from "../lib/eol";
import { changesBetween } from "../lib/merge3";
import { aiReviewExtension, proposalsOf, resolveProposal, setProposals } from "../lib/cm-ai-review";
import { decide, mayAccept, onReviews, planProposals, reviewsFor } from "../lib/ai-review";
import { hasFields, toCmTemplate } from "../lib/snippet-syntax";
import { setFaults, spellExtension } from "../lib/spell-ext";
import { checkGrammar, checkSpelling, spellAutocorrect } from "../spell-actions";
import { currentLang, t, type UiLang } from "../i18n";
import { translateDiag, translateHint } from "../lib/typst-errors";
import { insideMath } from "../lib/symbols";
import { peopleCompletions, refCompletions, typstCompletions } from "../lib/completions";
import { editors, received, refsCache } from "../lib/bridge";
import { applyQuickFix, explainError, fixesFor, fixLabel } from "../actions/fixes";
import { nextEditAi, peekProposal, slashOpeners, findByPrefix, followCursor, followJump, directoryOf, pasteImageFromClipboard, refuseIfReadOnly, renameAt, setBuffer, setPref } from "../actions";
import { CODE_SIZE, codeSizeOf, scaleCodeSize, zoomKey } from "../lib/zoom";
import { attachPinch } from "../lib/pinch";
import { isReadOnly } from "../lib/readonly";
import { slashCompletions } from "../lib/slash-menu";
import { slashHint } from "../lib/slash-hint";
import { nextEdit } from "../lib/cm-next-edit";
import { looksLikeTable, parseTsv } from "../lib/table-builder";
import { fnTip, labelAt, projectFns, wordAt, callParenAfter } from "../lib/fn-hover";
import { toggleMark } from "../lib/marks";
import { passageAt } from "../lib/suggestions";
import { lineErrors, setLineErrors } from "../lib/inline-error";
import { api, type JumpTarget } from "../api";
import { definitionLines, peekExtension, setPeek } from "../lib/peek";
import { signatureHelp, sigDom } from "../lib/signature-help";
import { toast, useStore } from "../store";
import type { Diag } from "../api";

function toDiagnostics(state: EditorState, list: Diag[], lang: UiLang, actionsOf: (d: Diag, i: number) => Diagnostic["actions"]): Diagnostic[] {
  const doc = state.doc;
  return list.map((d, i) => {
    const l1 = doc.line(Math.min(Math.max(d.line, 1), doc.lines));
    const from = Math.min(l1.from + d.column - 1, l1.to);
    const l2 = doc.line(Math.min(Math.max(d.end_line, 1), doc.lines));
    let to = Math.min(l2.from + d.end_column - 1, l2.to);
    if (to <= from) to = Math.min(from + 1, doc.length);
    const m = translateDiag(d.message, lang);
    const hint = d.hints.length ? "\n" + d.hints.map((h) => "→ " + translateHint(h, lang).text).join("\n") : "";
    return { from, to: Math.max(to, from), severity: d.severity, message: m.text + hint + (m.original ? `\n(${m.original})` : ""), source: "typst", actions: actionsOf(d, i) };
  });
}

export function Editor({ root, path }: { root: string; path: string }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const current = useRef(path);
  const silent = useRef(false);
  const hl = useRef<Highlight | null>(null);

  const text = useStore((s) => s.projects[root]?.buffers[path]);
  const rev = useStore((s) => s.projects[root]?.rev[path] ?? 0);
  const diagnostics = useStore((s) => s.projects[root]?.compile.diagnostics);
  const aiOn = useStore((s) => s.settings.prefs["aiEnabled"] === true);
  const uiPref = useStore((s) => s.settings.prefs["uiLang"]);
  const uiLang = (uiPref === "en" || uiPref === "de" || uiPref === "fr" ? uiPref : currentLang()) as UiLang;

  // Code size: two fingers on the touchpad or Ctrl + wheel; Ctrl+0 restores the normal size.
  const sizePref = useStore((s) => s.settings.prefs["codeSize"]);
  const [size, setSize] = useState(() => codeSizeOf(sizePref));
  useEffect(() => setSize(codeSizeOf(sizePref)), [sizePref]);
  useEffect(() => { view.current?.requestMeasure(); }, [size]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const detach = attachPinch(el, (f) => resize((s) => scaleCodeSize(s, f)), (m) => void api.logEvent("INFO", `code — ${m}`));
    return () => { clearTimeout(saveTimer.current); detach(); };
  }, []);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Changes the size at once and saves it 0.6 s after the last change. */
  function resize(fn: (s: number) => number) {
    const n = fn(sizeRef.current);
    if (n === sizeRef.current) return;
    sizeRef.current = n;
    setSize(n);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void setPref("codeSize", Math.round(n * 10) / 10), 600);
  }

  const merged = () => {
    const k = root + "\0" + current.current, st = useStore.getState();
    return [...(st.faults[k] ?? []), ...(st.grammarFaults[k] ?? [])];
  };

  /** Displays the AI's pending changes in the open file (and reports those not found there). */
  const syncAi = () => {
    const v = view.current;
    if (!v) return;
    const file = current.current;
    const shown = proposalsOf(v.state);
    const plan = planProposals(v.state.doc.toString(), reviewsFor(root, file), shown);
    const same = plan.proposals.length === shown.length && plan.proposals.every((p, i) => p === shown[i]);
    if (!same) v.dispatch({ effects: setProposals.of(plan.proposals) });
    for (const f of plan.failed) decide(root, f.key, f.state);
  };

  const extensions = (): Extension[] => [
    // Read-only: the cursor, selection and search work, but no change enters the text,
    // whatever the path (keyboard, paste, insertion by a button). The text read again from disk does get through (silent).
    ...(isReadOnly(root) ? [
      EditorState.readOnly.of(true),
      EditorState.changeFilter.of(() => silent.current),
      EditorView.domEventHandlers({ beforeinput: () => { refuseIfReadOnly(root); return false; } }),
    ] : []),
    lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), history(), drawSelection(), indentOnInput(),
    bracketMatching(), closeBrackets(), highlightSelectionMatches(), highlightExtension, lineErrors,
    aiReviewExtension((key, accepted) => {
      // Accepting a change that breaks the trial compilation: we ask first.
      void (accepted ? mayAccept(root, key) : Promise.resolve(true)).then((go) => {
        const v = view.current;
        if (go && v && resolveProposal(v, key, accepted)) decide(root, key, accepted ? "ok" : "no");
      });
    }, (key, box, pinned) => peekProposal(root, current.current, key, box, pinned)),
    spellExtension({
      onFault: (view, from, to, x, y) => {
        const word = view.state.doc.sliceString(from, to);
        const all = merged();
        const f = all.find((q) => q.from === from && q.to === to) ?? all.find((q) => q.word === word);
        if (f) useStore.setState({ spellMenu: { root, path: current.current, from, to, word, lang: f.lang, x, y, grammar: f.grammar } });
      },
    }),
    // Ctrl + "+" / "-" enlarges / reduces the code, Ctrl + 0 restores the normal size (AZERTY keyboards included).
    EditorView.domEventHandlers({
      keydown: (e) => {
        const k = zoomKey(e);
        if (!k) return false;
        e.preventDefault();
        resize((s) => (k === "reset" ? CODE_SIZE : scaleCodeSize(s, k === "in" ? 1.1 : 1 / 1.1)));
        return true;
      },
    }),
    lintGutter(), search({ top: true }), peekExtension,
    EditorView.lineWrapping, EditorState.tabSize.of(2), typstLanguage, typstHighlight,
    // Right-click on a selected passage: "Ask the AI" menu (if the assistant is enabled).
    EditorView.domEventHandlers({
      contextmenu(e, v) {
        const sel = v.state.selection.main;
        if (sel.empty || useStore.getState().settings.prefs["aiEnabled"] !== true) return false;
        const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null || pos < sel.from || pos > sel.to) return false;
        e.preventDefault();
        useStore.setState({ aiMenu: {
          root, file: current.current, text: v.state.sliceDoc(sel.from, sel.to),
          line1: v.state.doc.lineAt(sel.from).number, line2: v.state.doc.lineAt(sel.to).number, x: e.clientX, y: e.clientY,
        } });
        return true;
      },
    }),
    slashHint(() => {
      const p = useStore.getState().settings.prefs;
      return !isReadOnly(root) && /\.typ$/i.test(current.current) && p["slashMenu"] !== false && p["slashHint"] !== false;
    }),
    // Continuation of repeated edits (without AI), and the AI if the user enabled it for that. Not while they are reviewing suggestions.
    nextEdit({
      on: () => !isReadOnly(root) && /\.typ$/i.test(current.current) && useStore.getState().settings.prefs["nextEdit"] !== false && !(view.current && proposalsOf(view.current.state).length),
      ai: () => nextEditAi(root, current.current),
    }),
    // Tooltips and suggestion list placed above the whole window: the preview beside no longer cuts them.
    tooltips({ parent: document.getElementById("root") ?? document.body }), // in #root, which has its own stacking: in <body>, tooltips went over the windows
    autocompletion({
      maxRenderedOptions: 40, tooltipClass: () => "typhive-ac",
      override: [typstCompletions(() => (useStore.getState().projects[root]?.tree ?? []).filter((e) => !e.is_dir).map((e) => e.path), () => projectFns(root, () => unsavedOf(root))), refCompletions(() => refsCache[root]), peopleCompletions(() => directoryOf(root).people),
        // "/" menu (heading, table, image, formula…); table and formula open their window.
        slashCompletions(() => !isReadOnly(root) && /\.typ$/i.test(current.current) && useStore.getState().settings.prefs["slashMenu"] !== false, slashOpeners(root, () => current.current))],
    }),
    keymap.of([
      {
        // "tbl" then Tab: inserts the snippet with that prefix
        key: "Tab",
        run: (v) => {
          if (completionStatus(v.state) === "active") return acceptCompletion(v);
          const h = editors[root];
          return h ? h.expandPrefix((w) => findByPrefix(root, w)?.body ?? null) : false;
        },
      },
      // Ctrl+I is italics (see keymap.ts), not selecting the passage.
      ...closeBracketsKeymap, ...defaultKeymap.filter((k) => k.key !== "Mod-i"), ...searchKeymap, ...historyKeymap, ...completionKeymap, ...lintKeymap, indentWithTab,
    ]),
    // Tooltip of all the parameters while writing a call (`#figure(`). Same setting as hover help.
    signatureHelp((text, pos) => api.signatureHelp(root, current.current, text, pos),
      () => /\.typ$/i.test(current.current) && useStore.getState().settings.prefs["hoverHelp"] !== false),
    hoverTooltip(async (view, pos) => {
      if (!/\.typ$/i.test(current.current) || useStore.getState().settings.prefs["hoverHelp"] === false) return null;
      const l = view.state.doc.lineAt(pos);
      const word = wordAt(l.text, pos - l.from);
      // Name of a called function (figure, image, table…): the same tooltip as while writing, with all its parameters.
      const paren = callParenAfter(l.text, pos - l.from);
      if (paren !== null && !(word && (await projectFns(root, () => unsavedOf(root)).catch(() => [])).some((f) => f.name === word))) {
        const sig = await api.signatureHelp(root, current.current, view.state.doc.toString(), l.from + paren).catch(() => null);
        if (sig) return { pos, above: true, create: () => ({ dom: sigDom({ ...sig, active: null }) }) };
      }
      const [info, fns] = await Promise.all([
        api.hoverInfo(root, current.current, l.number, pos - l.from + 1).catch(() => null),
        word ? projectFns(root, () => unsavedOf(root)) : Promise.resolve([]),
      ]);
      // Function written in the project (#let): only our tooltip is shown, clear (Typst's help repeats the comment).
      const mine = word ? fns.find((f) => f.name === word) : undefined;
      if (!info && !mine) return null;
      return {
        pos,
        above: true,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-typst-tip";
          dom.setAttribute("data-no-i18n", "");
          if (mine) {
            const tip = fnTip(mine);
            const head = document.createElement("div");
            head.className = "cm-fn-kind";
            head.textContent = t("Fonction de votre projet");
            const usage = document.createElement("pre");
            usage.className = "cm-fn-usage";
            usage.textContent = tip.usage;
            dom.append(head, usage);
            if (tip.doc) {
              const doc = document.createElement("div");
              doc.className = "cm-fn-doc";
              doc.textContent = tip.doc;
              dom.appendChild(doc);
            }
            const where = document.createElement("div");
            where.className = "cm-fn-where";
            where.textContent = t("Définie dans {file}, ligne {line} (Ctrl+clic pour y aller)", { file: tip.file, line: tip.line });
            const see = document.createElement("button");
            see.type = "button";
            see.className = "cm-fn-see";
            see.textContent = t("Voir le code ici");
            see.onclick = () => void showOrigin(root, current.current, view, pos);
            dom.append(where, see);
          } else if (info) {
            const body = document.createElement(info[0] === "code" ? "pre" : "div");
            body.textContent = info[1].length > 900 ? info[1].slice(0, 900) + " …" : info[1];
            dom.appendChild(body);
          }
          return { dom };
        },
      };
    }, { hoverTime: 450 }),
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null) return false;
        e.preventDefault();
        void findOrigin(root, current.current, view.state, pos).then((to) => { if (to) void followJump(root, to); });
        return true;
      },
      paste(e) {
        const cd = e.clipboardData;
        const img = Array.from(cd?.files ?? []).find((f) => f.type.startsWith("image/"))
          ?? Array.from(cd?.items ?? []).filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile()).find((f): f is File => !!f);
        if (!img) {
          // Table copied from Excel, LibreOffice, Google Sheets or Word: opened in the "Table" window to check it before inserting it.
          const text = cd?.getData("text/plain") ?? "";
          if (/\.typ$/i.test(current.current) && !isReadOnly(root) && looksLikeTable(text, cd?.getData("text/html") ?? "")) {
            e.preventDefault();
            useStore.setState({ modal: { type: "table-builder", root, rows: parseTsv(text) } });
            return true;
          }
          return false; // normal text: we let it through
        }
        e.preventDefault();
        void pasteImageFromClipboard(root, img); // refused (with a message) in read-only mode
        return true;
      },
    }),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !silent.current) setBuffer(root, current.current, u.state.doc.toString());
      // The preview follows the cursor (after the compilation if the text just changed).
      if ((u.selectionSet || u.docChanged) && !silent.current && u.view.hasFocus) followCursor(root, current.current, u.docChanged);
    }),
  ];

  // Creating the editor and the bridge used by snippets, outline, search…
  useEffect(() => {
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: text ?? "", extensions: extensions() }) });
    view.current = v;
    // Safety net: if CodeMirror's base styles are not applied (shifted display), it is logged and the layout is restored.
    requestAnimationFrame(() => {
      try {
        const cs = getComputedStyle(v.scrollDOM);
        const off = v.contentDOM.getBoundingClientRect().top - v.scrollDOM.getBoundingClientRect().top;
        if (cs.display !== "flex" || off > 200) {
          void api.logEvent("ERREUR-EDITEUR", `mise en page inattendue : display=${cs.display} décalage=${Math.round(off)}px`);
          v.scrollDOM.style.setProperty("display", "flex", "important");
          v.scrollDOM.style.setProperty("align-items", "flex-start", "important");
          v.requestMeasure();
        }
      } catch { /* ignored */ }
    });
    /** Action that changes the text: refused, with a message, in a read-only project. */
    const edit = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => { if (!refuseIfReadOnly(root)) f(...a); };
    editors[root] = {
      insert: edit((t: string) => {
        v.dispatch(v.state.replaceSelection(t));
        v.focus();
      }),
      around() {
        const s = v.state.selection.main, a = v.state.doc.lineAt(s.from), b = v.state.doc.lineAt(s.to);
        return { before: v.state.sliceDoc(a.from, s.from), selected: v.state.sliceDoc(s.from, s.to), after: v.state.sliceDoc(s.to, b.to) };
      },
      insertTemplate: edit((tpl: string) => {
        const { from, to } = v.state.selection.main;
        snippet(tpl)(v, null, from, to);
        v.focus();
      }),
      insertSnippet: edit((body: string) => {
        const { from, to } = v.state.selection.main;
        if (hasFields(body)) {
          snippet(toCmTemplate(body))(v, null, from, to);
        } else {
          v.dispatch(v.state.replaceSelection(body));
        }
        v.focus();
      }),
      goTo(line, column) {
        const l = v.state.doc.line(Math.min(Math.max(line, 1), v.state.doc.lines));
        const pos = Math.min(l.from + Math.max(column - 1, 0), l.to);
        v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "center" }) });
        v.focus();
      },
      goToOffset(pos) {
        const p = Math.min(Math.max(pos, 0), v.state.doc.length);
        v.dispatch({ selection: { anchor: p }, effects: EditorView.scrollIntoView(p, { y: "center" }) });
        v.focus();
      },
      offset: () => v.state.selection.main.from,
      focus: () => v.focus(),
      inMath: () => insideMath(v.state.doc.sliceString(0, v.state.selection.main.head)),
      highlight(query, caseSensitive = false) {
        hl.current = query ? { query, caseSensitive } : null;
        v.dispatch({ effects: setHighlight.of(hl.current) });
      },
      setFaults(faults) {
        v.dispatch({ effects: setFaults.of(faults) });
      },
      replaceRange: edit((from: number, to: number, text: string, expected?: string) => {
        // The text moved since the menu opened: replace nothing rather than the wrong passage.
        if (expected !== undefined && v.state.doc.sliceString(from, to) !== expected) return;
        v.dispatch({ changes: { from, to, insert: text } });
      }),
      edit: edit((edits: { from: number; to: number; insert: string }[]) => {
        v.dispatch({ changes: edits, scrollIntoView: true, userEvent: "input" });
        v.focus();
      }),
      selection() {
        const v = view.current;
        const s = v?.state.selection.main;
        if (!v || !s || s.empty) return null;
        const { doc } = v.state;
        return { text: doc.sliceString(s.from, s.to), line1: doc.lineAt(s.from).number, line2: doc.lineAt(s.to).number };
      },
      passage() {
        const s = v.state.selection.main;
        return passageAt(v.state.doc.toString(), s.from, s.to);
      },
      cursor() {
        const pos = v.state.selection.main.from; // selection: its start; otherwise the cursor

        const l = v.state.doc.lineAt(pos);
        return { line: l.number, column: pos - l.from + 1 };
      },
      wrap: edit((before: string, after: string, placeholder: string) => {
        const { from, to } = v.state.selection.main;
        const sel = v.state.sliceDoc(from, to);
        const inner = sel || placeholder;
        v.dispatch({ changes: { from, to, insert: before + inner + after }, selection: { anchor: from + before.length, head: from + before.length + inner.length } });
        v.focus();
      }),
      mark(mark) {
        if (!v.hasFocus || !/\.typ$/i.test(current.current) || refuseIfReadOnly(root)) return;
        const { from, to } = v.state.selection.main;
        const e = toggleMark(v.state.doc.toString(), from, to, mark);
        v.dispatch({ changes: e.changes, selection: { anchor: e.anchor, head: e.head }, userEvent: "input", scrollIntoView: true });
      },
      rename() {
        const head = v.state.selection.main.head, l = v.state.doc.lineAt(head);
        void renameAt(root, l.text, head - l.from);
      },
      definition() {
        void findOrigin(root, current.current, v.state, v.state.selection.main.head).then((to) => {
          if (to) void followJump(root, to);
          else toast("info", "Rien à ouvrir ici : placez le curseur sur une étiquette (@fig), une fonction ou un nom de fichier.");
        });
      },
      peek() { void showOrigin(root, current.current, v, v.state.selection.main.head); },
      linePrefix: edit((prefix: string) => {
        const { from, to } = v.state.selection.main;
        const first = v.state.doc.lineAt(from).number;
        const last = v.state.doc.lineAt(to).number;
        const strip = /^(=+ |[-+] )/;
        const changes: { from: number; to: number; insert: string }[] = [];
        for (let n = first; n <= last; n++) {
          const l = v.state.doc.line(n);
          const m = strip.exec(l.text)?.[0] ?? "";
          changes.push({ from: l.from, to: l.from + m.length, insert: m === prefix ? "" : prefix });
        }
        v.dispatch({ changes });
        v.focus();
      }),
      getText: () => v.state.doc.toString(),
      replaceAll: edit((t: string) => {
        const head = Math.min(v.state.selection.main.head, t.length);
        v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: head }, scrollIntoView: true });
      }),
      aiDecide(key, accepted) {
        if (accepted && refuseIfReadOnly(root)) return false;
        if (!resolveProposal(v, key, accepted)) return false;
        decide(root, key, accepted ? "ok" : "no");
        return true;
      },
      proposals: () => proposalsOf(v.state),
      aiReveal(key) {
        const p = proposalsOf(v.state).find((x) => x.key === key);
        if (!p) return false;
        v.dispatch({ selection: { anchor: p.from }, effects: EditorView.scrollIntoView(p.from, { y: "center" }) });
        return true;
      },
      expandPrefix(lookup) {
        if (isReadOnly(root)) return false;
        const sel = v.state.selection.main;
        if (!sel.empty) return false;
        const l = v.state.doc.lineAt(sel.head);
        const word = /[\w-]+$/.exec(l.text.slice(0, sel.head - l.from))?.[0];
        const body = word ? lookup(word) : null;
        if (!word || body === null) return false;
        const start = sel.head - word.length;
        if (hasFields(body)) {
          snippet(toCmTemplate(body))(v, null, start, sel.head);
        } else {
          v.dispatch({ changes: { from: start, to: sel.head, insert: body }, selection: { anchor: start + body.length } });
        }
        return true;
      },
    };
    const offAi = onReviews((r) => { if (r === root) syncAi(); });
    syncAi();
    return () => {
      offAi();
      if (editors[root]) delete editors[root];
      v.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  // Tab change: the history (undo/redo) of each file is kept
  useEffect(() => {
    const v = view.current;
    if (!v || current.current === path) return;
    states.current.set(current.current, v.state);
    current.current = path;
    const cached = states.current.get(path);
    const wanted = useStore.getState().projects[root]?.buffers[path] ?? "";
    silent.current = true;
    v.setState(cached && cached.doc.toString() === wanted ? cached : EditorState.create({ doc: wanted, extensions: extensions() }));
    silent.current = false;
    if (hl.current) v.dispatch({ effects: setHighlight.of(hl.current) });
    syncAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Text modified outside the editor (pull, restore, replace…)
  useEffect(() => {
    const v = view.current;
    if (!v || text === undefined || sameText(v.state.doc.toString(), text)) return;
    silent.current = true;
    // Only the differing pieces are replaced (the cursor stays where it was); the displayed AI changes are put back in place.
    // Work received from a colleague: Ctrl+Z must not remove it.
    const mail = received.get(root + "\0" + path) === text;
    received.delete(root + "\0" + path);
    v.dispatch({ changes: changesBetween(v.state.doc.toString(), toLf(text)), effects: setProposals.of([]), annotations: mail ? Transaction.addToHistory.of(false) : [] });
    silent.current = false;
    syncAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, text]);

  // Spelling: check 0.7 s after the last keystroke, and at each dictionary or setting change
  const spellRev = useStore((s) => s.spellRev);
  const grammarOn = useStore((s) => s.settings.prefs["grammarOn"] === true);
  useEffect(() => {
    if (text === undefined) return;
    const t = setTimeout(() => {
      const mine = path;
      void checkSpelling(root, mine, text).then((faults) => {
        const v = view.current;
        if (!v || current.current !== mine || v.state.doc.toString() !== text) return;
        v.dispatch({ effects: setFaults.of(merged()) });
        if (spellAutocorrect()) void autocorrect(v, faults);
      });
    }, 700);
    return () => clearTimeout(t);
  }, [text, path, root, spellRev]);

  // Grammar (online, if enabled): 2.5 s after the last keystroke
  useEffect(() => {
    if (text === undefined) return;
    const t = setTimeout(() => {
      const mine = path;
      void checkGrammar(root, mine, text).then(() => {
        const v = view.current;
        if (!v || current.current !== mine || v.state.doc.toString() !== text) return;
        v.dispatch({ effects: setFaults.of(merged()) });
      });
    }, 2500);
    return () => clearTimeout(t);
  }, [text, path, root, spellRev, grammarOn]);

  // Typst errors and warnings underlined in the code
  useEffect(() => {
    const v = view.current;
    if (!v || !diagnostics) return;
    const mine = diagnostics.filter((d) => d.file === path);
    const shown = v.state.doc.toString();
    const fixes = fixesFor(root, path, shown, mine);
    v.dispatch(setDiagnostics(v.state, toDiagnostics(v.state, mine, uiLang, (d, i) => [
      ...fixes[i]!.map((f) => ({ name: fixLabel(f), apply: () => void applyQuickFix(root, path, shown, f) })),
      ...(aiOn && d.severity === "error" && !isReadOnly(root) ? [{ name: t("✨ Corriger avec l'IA"), apply: () => void explainError(root, d) }] : []),
    ])));
    v.dispatch({ effects: setLineErrors.of(mine.filter((d) => d.severity === "error").map((d) => ({ line: d.line, text: translateDiag(d.message, uiLang).text }))) });
  }, [diagnostics, path, text, uiLang, aiOn, root]);

  return <div ref={host} className="absolute inset-0" style={{ "--code-size": `${size}px`, touchAction: "pan-x pan-y" } as React.CSSProperties} />;
}

import { suggest } from "../lib/spell";
import type { Fault } from "../lib/spell";

/** Autocorrection (off by default): replaces a word ended by a space only when the correction is obvious. */
async function autocorrect(v: EditorView, faults: Fault[]) {
  const head = v.state.selection.main.head;
  const f = faults.find((q) => q.to + 1 === head && v.state.doc.sliceString(q.to, head) === " ");
  if (!f) return;
  const [best] = await suggest(f.lang, f.word);
  if (!best || best[0]!.toLowerCase() !== f.word[0]!.toLowerCase() || Math.abs(best.length - f.word.length) > 1) return;
  if (v.state.doc.sliceString(f.from, f.to) !== f.word) return;
  const fixed = f.word[0] === f.word[0]!.toUpperCase() && best[0] !== best[0]!.toUpperCase() ? best[0]!.toUpperCase() + best.slice(1) : best;
  v.dispatch({ changes: { from: f.from, to: f.to, insert: fixed } });
}

/**
 * Looks for the place where what is at `pos` is written: definition found by Typst; otherwise (document that does not compile)
 * project function of that name (#let), then label or cited source. Returns `null` if nothing is found.
 */
async function findOrigin(root: string, file: string, state: EditorState, pos: number): Promise<JumpTarget | null> {
  const l = state.doc.lineAt(pos);
  const col = pos - l.from;
  const at = (f: string, line: number, column = 1): JumpTarget => ({ kind: "file", file: f, line, column, url: null, page: 0, x: 0, y: 0 });
  // Cursor right after the name ("@fig|"): Typst looks at what follows, so we also ask for the letter before.
  for (const c of [col, col - 1]) {
    if (c < 0) continue;
    const t = await api.definitionAt(root, file, l.number, c + 1).catch(() => null);
    if (t) return t;
  }
  const label = labelAt(l.text, col);
  if (label) {
    const refs = refsCache[root];
    const found = refs?.labels.find(([name]) => name === label);
    if (found) return at(found[1], found[2]);
    const entry = refs?.entries.find((x) => x.key === label);
    if (entry) return at(entry.file, entry.line);
  }
  const word = wordAt(l.text, col);
  const fn = word ? (await projectFns(root, () => unsavedOf(root))).find((x) => x.name === word) : undefined;
  return fn ? at(fn.file, fn.line) : null;
}

/** Alt+F12: shows under the line the code of what is at `pos` (function, label, file), without moving the cursor. */
async function showOrigin(root: string, file: string, v: EditorView, pos: number) {
  const to = await findOrigin(root, file, v.state, pos);
  if (!to?.file || !/\.(typ|bib|ya?ml|csv|json|txt|md)$/i.test(to.file)) {
    toast("info", "Rien à montrer ici : placez le curseur sur une fonction de votre projet ou une étiquette (@fig). Pour une fonction de Typst, survolez son nom.");
    return;
  }
  const p = useStore.getState().projects[root];
  const text = to.file === file ? v.state.doc.toString() : p?.buffers[to.file] ?? (await api.readText(root, to.file).then(toLf).catch(() => null));
  if (text === null || pos > v.state.doc.length || !v.dom.isConnected) return;
  v.dispatch({ effects: [setPeek.of({ at: pos, file: to.file, line: to.line, ...definitionLines(text, to.line), open: () => void followJump(root, to) }), closeHoverTooltips] });
}

/** Texts modified but not saved yet (to read up-to-date project functions). */
function unsavedOf(root: string): Record<string, string> {
  const p = useStore.getState().projects[root];
  return p ? Object.fromEntries(Object.entries(p.buffers).filter(([k, v]) => p.saved[k] !== v)) : {};
}
