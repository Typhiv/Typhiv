// Citation style and glossary, end to end in the interface: what is written, where, and what is refused. The engine is
// imitated (its own tests: crates/typhive-core/tests/glossaire.rs).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./dialog", () => ({ open: vi.fn(async () => null), save: vi.fn(async () => null) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn(), openUrl: vi.fn(), openPath: vi.fn() }));

import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { api, type TextEdit } from "../api";
import { mainAsker, openFile, openProjectAt, placeSource, placeWord, prepareReferences, renameLabel, renameSource, saveSource, saveWord, setBuffer, setCiteStyle, withEdits } from "../actions";
import { getProject, updateProject, useStore } from "../store";
import { editors, refsCache, type EditorHandle } from "./bridge";
import { refCompletions } from "./completions";
import { installFakeApi, sleep, until, type FakeDisk } from "./fake-api";
import { STARTERS, emptyWord, tabsOf } from "./glossary";

const ROOT = "C:/projets/memoire";
const p = () => getProject(ROOT)!;
const word = { ...emptyWord(), key: "hei", short: "HEI" };
const failure = { ok: false, superseded: false, pages: [], ms: 1, words: 0, diagnostics: [{ severity: "error", message: "unknown variable: x" }] };
let disk: FakeDisk;

beforeEach(async () => {
  disk = installFakeApi({ "main.typ": "Un.\r\nDeux.\r\n", "layout/fin.typ": "#bibliography(\"r.bib\")\n", "references/acronymes.typ": "#let mes-acronymes = (\n)\n" });
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [] });
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => !!p().tree.length, "tree loaded");
  updateProject(ROOT, (q) => ({ compile: { ...q.compile, ok: true } }));
  vi.spyOn(api, "referencesInstall").mockResolvedValue([]);
  vi.spyOn(api, "citeState").mockResolvedValue({ style: "ieee", placed: true, sources: ["r.bib"], own: [] });
  vi.spyOn(api, "glossaryEdit").mockResolvedValue({ file: "references/acronymes.typ", from: 23, to: 23, insert: "  (key: \"hei\"),\n" });
  vi.spyOn(api, "glossaryConnect").mockResolvedValue([{ file: "main.typ", from: 0, to: 0, insert: "#show: a\n\n" }, { file: "main.typ", from: 11, to: 12, insert: "\n#tables()\n" }] as TextEdit[]);
  vi.spyOn(api, "citeChange").mockResolvedValue([{ file: "layout/fin.typ", from: 21, to: 21, insert: ", style: \"apa\"" }]);
});
afterEach(async () => { await sleep(30); delete editors[ROOT]; delete refsCache[ROOT]; vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [] }); });

describe("glossary", () => {
  it("first word: the list and the main file are written, line endings kept, nothing opened needlessly", async () => {
    const tabs = p().tabs.length;
    expect(await saveWord(ROOT, STARTERS[0]!, "add", word)).toBeNull();
    expect(api.referencesInstall).toHaveBeenCalledOnce();
    expect(disk.files.get("references/acronymes.typ")).toBe("#let mes-acronymes = (\n  (key: \"hei\"),\n)\n");
    const main = p().buffers["main.typ"] ?? disk.files.get("main.typ")!;
    expect(main).toBe("#show: a\r\n\r\nUn.\r\nDeux.\r\n#tables()\r\n");
    expect(p().tabs.length).toBe(tabs);
  });

  it("a document that would no longer compile: nothing is written, and Typst's message is given", async () => {
    vi.mocked(api.checkCompile).mockResolvedValue(failure as never);
    const before = new Map(disk.files);
    expect(await saveWord(ROOT, STARTERS[0]!, "add", word)).toContain("unknown variable: x");
    expect([...disk.files]).toEqual([...before]);
  });

  it("the lists of a template: no folder added; deleting never touches the main file", async () => {
    await saveWord(ROOT, { name: "mes-acronymes", file: "settings/acronymes.typ" }, "add", word);
    expect(api.referencesInstall).not.toHaveBeenCalled();
    vi.mocked(api.glossaryConnect).mockClear();
    await saveWord(ROOT, STARTERS[0]!, "delete", word);
    expect(api.glossaryConnect).not.toHaveBeenCalled();
  });

  it("an open list, with typing not saved yet: the typing is kept", async () => {
    await openFile(ROOT, "references/acronymes.typ");
    setBuffer(ROOT, "references/acronymes.typ", "#let mes-acronymes = (\n)\n// tapé");
    expect(await saveWord(ROOT, STARTERS[0]!, "add", word)).toBeNull();
    expect(p().buffers["references/acronymes.typ"]).toContain("(key: \"hei\")");
    expect(p().buffers["references/acronymes.typ"]).toContain("// tapé");
    expect(vi.mocked(api.glossaryEdit).mock.calls[0]![1]["references/acronymes.typ"]).toContain("// tapé");
  });

  it("a kind of list the project does not have keeps its tab, to add the first word", () => {
    const own = { kind: "acronyms", name: "mes-acronymes", file: "settings/acronymes.typ", words: [word] };
    expect(tabsOf([own]).map((l) => l.file)).toEqual(["settings/acronymes.typ", "references/abreviations.typ", "references/termes.typ"]);
    expect(tabsOf([]).map((l) => l.kind)).toEqual(["acronyms", "abbreviations", "terms"]);
  });

  it("typing @ offers the words with their long form, but not in #cite", () => {
    const rep = { entries: [], labels: [], missing: [], unused: [], glossary: [], used_bibs: [], words: [["hei", "HEI", "Haute École"]] as [string, string, string][] };
    const ask = (doc: string) => refCompletions(() => rep)(new CompletionContext(EditorState.create({ doc }), doc.length, true)) as { options: { label: string; detail?: string }[] } | null;
    expect(ask("À la @h")!.options).toMatchObject([{ label: "hei", detail: "HEI · Haute École" }]);
    expect(ask("#cite(<h")).toBeNull();
  });
});

/** Small editor: its text really changes, so what is on screen can be checked. */
function editor(start: string, at: number) {
  const s = { text: start, caret: -1 };
  editors[ROOT] = {
    getText: () => s.text, offset: () => at, focus: () => {}, goToOffset: (n: number) => { s.caret = n; },
    edit: (list: { from: number; to: number; insert: string }[]) => { let out = "", last = 0; for (const e of list) { out += s.text.slice(last, e.from) + e.insert; last = e.to; } s.text = out + s.text.slice(last); },
  } as unknown as EditorHandle;
  return s;
}

describe("« Placer »", () => {
  const src = { key: "curie1910", file: "r.bib" };
  beforeEach(async () => {
    await openFile(ROOT, "main.typ");
    vi.spyOn(api, "sourcesConnect").mockReset().mockResolvedValue([]);
    vi.mocked(api.glossaryConnect).mockResolvedValue([]);
  });

  it("a space only where the citation would stick to a word", async () => {
    for (const [doc, at, wanted] of [["la fin", 2, "la @hei fin"], ["la  fin", 3, "la @hei fin"], ["(", 1, "(@hei"], ["ab", 1, "a @hei b"]] as const) {
      const e = editor(doc, at);
      expect(await placeWord(ROOT, "hei")).toBeNull();
      expect(e.text).toBe(wanted);
      await sleep(5);
      expect(e.text.slice(0, e.caret).trimEnd().endsWith("@hei")).toBe(true);
    }
  });

  it("the missing #import goes to the top, the lists to the end, the word where the cursor is", async () => {
    const doc = "Un mot.\nFin.\n";
    vi.mocked(api.glossaryConnect).mockResolvedValue([{ file: "main.typ", from: 0, to: 0, insert: "#import \"x\"\n\n" }, { file: "main.typ", from: 12, to: 13, insert: "\n\n#tables()\n" }]);
    for (const [at, wanted] of [[2, "Un @hei mot.\nFin."], [0, " @hei Un mot.\nFin.".trim()], [13, "Un mot.\nFin.@hei"]] as const) {
      const e = editor(doc, at);
      expect(await placeWord(ROOT, "hei")).toBeNull();
      expect(e.text).toBe(`#import "x"\n\n${wanted}\n\n#tables()\n`);
    }
    // The text on screen is what the engine reads, even before it is saved.
    expect(vi.mocked(api.glossaryConnect).mock.calls.at(-1)![2]["main.typ"]).toBe(doc);
  });

  it("cursor never put in the text: the word goes to the end of the text, not before the settings", async () => {
    const top = '#import "x": *\n#show: a\n\n#set page(numbering: "1")\n';
    for (const [doc, wanted] of [["= Un\nFin.\n\n#tables-glossaire()\n#bibliography(\"r.bib\")\n", "= Un\nFin.\n\n@hei\n\n#tables-glossaire()\n#bibliography(\"r.bib\")\n"], ["= Un\nFin.\n", "= Un\nFin.\n\n@hei\n"]] as const) {
      const e = editor(top + doc, 0);
      expect(await placeWord(ROOT, "hei")).toBeNull();
      expect(e.text).toBe(top + wanted);
      await sleep(5);
      expect(e.text.slice(0, e.caret).endsWith("@hei")).toBe(true);
    }
    // Lists added at the end in the same go.
    const doc = top + "Fin.\n";
    vi.mocked(api.glossaryConnect).mockResolvedValue([{ file: "main.typ", from: doc.length - 1, to: doc.length, insert: "\n\n#tables()\n" }]);
    const e = editor(doc, 0);
    await placeWord(ROOT, "hei");
    expect(e.text).toBe(top + "Fin.\n\n@hei\n\n#tables()\n");
  });

  it("a source: the bibliography is completed in its own file; a key « @ » cannot read is written otherwise", async () => {
    vi.mocked(api.sourcesConnect).mockResolvedValue([{ file: "layout/fin.typ", from: 14, to: 21, insert: "(\"r.bib\", \"/b.bib\")" }]);
    const e = editor("Voir", 4);
    expect(await placeSource(ROOT, src)).toBeNull();
    expect(e.text).toBe("Voir @curie1910");
    expect(p().buffers["layout/fin.typ"] ?? disk.files.get("layout/fin.typ")).toBe("#bibliography((\"r.bib\", \"/b.bib\"))\n");
    vi.mocked(api.sourcesConnect).mockResolvedValue([]);
    const f = editor("Voir ", 5);
    await placeSource(ROOT, { key: "10.1/x", file: "r.bib" });
    expect(f.text).toBe('Voir #cite(label("10.1/x"))');
  });

  it("refused: nothing is written, and the reason is given", async () => {
    vi.mocked(api.checkCompile).mockResolvedValue(failure as never);
    const e = editor("Voir", 4), before = new Map(disk.files);
    expect(await placeSource(ROOT, src)).toContain("unknown variable: x");
    expect(e.text).toBe("Voir");
    expect([...disk.files]).toEqual([...before]);
  });

  it("renaming a source: the .bib and the citations together, with its other fields, or nothing", async () => {
    disk.files.set("r.bib", "@book{a, title={T}}\r\n");
    disk.files.set("ch.typ", "Voir @a.\n");
    vi.spyOn(api, "sourcesRename").mockResolvedValue([{ file: "ch.typ", from: 6, to: 7, insert: "curie1910" }, { file: "r.bib", from: 6, to: 7, insert: "curie1910" }]);
    vi.spyOn(api, "sourcesEdit").mockImplementation(async (_r, over, file, _a, s) => { const at = over[file]!.indexOf("{T}"); expect(s.key).toBe("curie1910"); return { file, from: at, to: at + 3, insert: "{U},\n  year = {1910}" }; });
    vi.mocked(api.checkCompile).mockResolvedValueOnce(failure as never);
    const s = { key: "curie1910", kind: "book", fields: [["title", "U"]] as [string, string][] };
    expect(await renameSource(ROOT, "r.bib", "a", "curie1910", s)).toContain("unknown variable: x");
    expect(disk.files.get("ch.typ")).toBe("Voir @a.\n");
    expect(await renameSource(ROOT, "r.bib", "a", "curie1910", s)).toBeNull();
    expect([disk.files.get("ch.typ"), disk.files.get("r.bib")]).toEqual(["Voir @curie1910.\n", "@book{curie1910, title={U},\r\n  year = {1910}}\r\n"]);
    // F2 on a citation goes the same way; on a word of the glossary, nothing is broken.
    refsCache[ROOT] = { entries: [{ key: "a", file: "r.bib" }], labels: [], words: [["hei", "HEI", ""]] } as never;
    vi.spyOn(api, "renameLabel").mockResolvedValue([]);
    await renameLabel(ROOT, "hei:pl");
    const asked = renameLabel(ROOT, "a");
    await until(() => !!useStore.getState().modal, "question");
    (useStore.getState().modal as unknown as { resolve: (v: string) => void }).resolve("@b");
    await asked;
    expect(vi.mocked(api.sourcesRename).mock.calls.at(-1)!.slice(2)).toEqual(["a", "b"]);
    expect(api.renameLabel).not.toHaveBeenCalled();
  });

  it("changing and deleting a source; one still cited is not deleted", async () => {
    disk.files.set("r.bib", "@book{a, title={T}}\r\n");
    vi.spyOn(api, "sourcesEdit").mockResolvedValue({ file: "r.bib", from: 15, to: 18, insert: "{U}" });
    const s = { key: "a", kind: "book", fields: [["title", "U"]] as [string, string][] };
    expect(await saveSource(ROOT, "r.bib", "delete", s, 2)).toContain("2");
    expect(api.sourcesEdit).not.toHaveBeenCalled();
    expect(await saveSource(ROOT, "r.bib", "change", s)).toBeNull();
    expect(disk.files.get("r.bib")).toBe("@book{a, title={U}}\r\n");
    expect(api.referencesInstall).not.toHaveBeenCalled();
    await saveSource(ROOT, "references/refs.bib", "add", s);
    expect(api.referencesInstall).toHaveBeenCalledOnce();
  });
});

// Seen by the user on 31 Dec 2026: « Aucun fichier .typ à compiler » instead of making what was missing.
describe("project without any document", () => {
  beforeEach(async () => {
    vi.spyOn(api, "sourcesConnect").mockReset().mockImplementation(async (_r, main, over) => { const n = (over[main] ?? disk.files.get(main)!).trimEnd().length; return [{ file: main, from: n, to: n + 1, insert: "\n\n#bibliography(\"/references/refs.bib\")\n" }]; });
    vi.spyOn(api, "sourcesEdit").mockResolvedValue({ file: "references/refs.bib", from: 0, to: 0, insert: "@book{a}\n" });
    disk.files.delete("main.typ"); disk.files.delete("layout/fin.typ");
    disk.files.set("references/refs.bib", "");
    updateProject(ROOT, () => ({ main: null, active: null, tabs: [], buffers: {}, saved: {} }));
  });
  const main = () => p().buffers["main.typ"] ?? disk.files.get("main.typ");

  it("the first source makes main.typ and its bibliography", async () => {
    expect(await saveSource(ROOT, "references/refs.bib", "add", { key: "a", kind: "book", fields: [] })).toBeNull();
    expect(api.referencesInstall).toHaveBeenCalledOnce();
    expect(disk.files.get("references/refs.bib")).toBe("@book{a}\n");
    expect(main()).toBe('#set text(lang: "fr")\n\n= Mon document\n\n#bibliography("/references/refs.bib")\n');
    expect(p().active).toBe("main.typ");
  });

  it("the first word too", async () => {
    vi.mocked(api.glossaryConnect).mockResolvedValue([{ file: "main.typ", from: 0, to: 0, insert: "#import \"x\"\n\n" }]);
    expect(await saveWord(ROOT, STARTERS[0]!, "add", word)).toBeNull();
    expect(main()).toBe('#import "x"\n\n#set text(lang: "fr")\n\n= Mon document\n');
  });

  it("« Placer » without any text open: at the end, before the bibliography", async () => {
    expect(await placeSource(ROOT, { key: "a", file: "references/refs.bib" })).toBeNull();
    expect(main()).toBe('#set text(lang: "fr")\n\n= Mon document\n\n@a\n\n#bibliography("/references/refs.bib")\n');
    vi.mocked(api.sourcesConnect).mockResolvedValue([]);
    updateProject(ROOT, () => ({ active: "references/refs.bib" }));
    expect(await placeSource(ROOT, { key: "b", file: "references/refs.bib" })).toBeNull();
    expect(main()).toContain('@a\n\n@b\n\n#bibliography');
  });

  it("a template that chooses its sources itself: the source is added all the same", async () => {
    disk.files.set("main.typ", "Texte.\n");
    updateProject(ROOT, () => ({ main: "main.typ" }));
    vi.mocked(api.sourcesConnect).mockRejectedValue(new Error("modèle"));
    expect(await saveSource(ROOT, "references/refs.bib", "add", { key: "a", kind: "book", fields: [] })).toBeNull();
    expect(disk.files.get("references/refs.bib")).toBe("@book{a}\n");
    expect(main()).toBe("Texte.\n");
  });

  it("no main.typ and several files: asked once, and the import goes into the chosen file", async () => {
    disk.files.set("annexe.typ", "Annexe.\n"); disk.files.set("these.typ", "Thèse.\n");
    updateProject(ROOT, () => ({ main: "annexe.typ" }));
    vi.spyOn(api, "mainChoices").mockResolvedValue(["annexe.typ", "these.typ"]);
    vi.spyOn(api, "setMainFile").mockResolvedValue(undefined);
    vi.mocked(api.glossaryConnect).mockImplementation(async (_r, m) => [{ file: m, from: 0, to: 0, insert: "#import \"x\"\n" }]);
    const ask = vi.fn(async (): Promise<string | null> => null);
    mainAsker.current = ask;
    try {
      expect(await saveWord(ROOT, STARTERS[0]!, "add", word)).toContain("document principal");
      expect([disk.files.get("annexe.typ"), disk.files.get("these.typ")]).toEqual(["Annexe.\n", "Thèse.\n"]);
      expect(api.setMainFile).not.toHaveBeenCalled();
      ask.mockResolvedValue("these.typ");
      expect(await saveWord(ROOT, STARTERS[0]!, "add", word)).toBeNull();
      expect(api.setMainFile).toHaveBeenCalledWith(ROOT, "these.typ");
      expect([disk.files.get("annexe.typ"), disk.files.get("these.typ")]).toEqual(["Annexe.\n", "#import \"x\"\nThèse.\n"]);
      // Nothing to write in the document: no question.
      ask.mockClear();
      vi.mocked(api.glossaryConnect).mockResolvedValue([]);
      await saveWord(ROOT, STARTERS[0]!, "add", word);
      expect(ask).not.toHaveBeenCalled();
    } finally { mainAsker.current = null; }
  });

  it("several additions in an empty file keep their order", async () => {
    disk.files.set("vide.typ", "");
    const at0 = (insert: string) => ({ file: "vide.typ", from: 0, to: 0, insert });
    expect((await withEdits(ROOT, [at0("#import\n"), at0("mot\n"), at0("listes")]))["vide.typ"]!.after).toBe("#import\nmot\nlistes");
  });
});

describe("citation style", () => {
  it("written where the bibliography is; refused if the document no longer compiles", async () => {
    expect(await setCiteStyle(ROOT, "apa")).toBe(true);
    expect(disk.files.get("layout/fin.typ")).toBe("#bibliography(\"r.bib\", style: \"apa\")\n");
    vi.mocked(api.checkCompile).mockResolvedValue(failure as never);
    vi.mocked(api.citeChange).mockResolvedValue([{ file: "layout/fin.typ", from: 0, to: 1, insert: "?" }]);
    expect(await setCiteStyle(ROOT, "ieee")).toBe(false);
    expect(disk.files.get("layout/fin.typ")).toContain("apa");
  });

  it("no source anywhere: the folder is made first; otherwise never", async () => {
    await setCiteStyle(ROOT, "apa");
    expect(api.referencesInstall).not.toHaveBeenCalled();
    vi.mocked(api.citeState).mockResolvedValue({ style: "ieee", placed: false, sources: [], own: [] });
    vi.mocked(api.referencesInstall).mockResolvedValue(["references/refs.bib"]);
    await setCiteStyle(ROOT, "apa");
    expect(api.referencesInstall).toHaveBeenCalledOnce();
    await prepareReferences(ROOT);
    expect(useStore.getState().toasts.at(-1)!.text).toContain("refs.bib");
    vi.mocked(api.referencesInstall).mockResolvedValue([]);
    await prepareReferences(ROOT);
    expect(useStore.getState().toasts.at(-1)!.kind).toBe("info");
  });

  it("several passages of one file, given in order", async () => {
    const r = await withEdits(ROOT, [{ file: "layout/fin.typ", from: 0, to: 1, insert: "A" }, { file: "layout/fin.typ", from: 14, to: 22, insert: "B" }]);
    expect(r["layout/fin.typ"]!.after).toBe("Abibliography(B\n");
  });
});
