import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cutSlide, readDeck, requestCompile, saveDeck, setTheme } from "../actions";
import { api, type CompileOutput, type DeckSlide, type DeckView, type ThemeChoice } from "../api";
import { useStore, type Project } from "../store";
import { blockedBy, changeOf, changesOf, fullSlides, isCopy, moveSlide, ranks, repeatSlide, sameOrder, slideNumber, startOrder, toggleSlide, withSettings } from "./deck";
import { installFakeApi, sleep } from "./fake-api";
import { choiceOf, firstFooter, readTheme, THEMES } from "./themes";
import { stepsEdit } from "./steps";

const slide = (o: Partial<DeckSlide> = {}): DeckSlide => ({ title: "x", hidden: false, settings: false, page: 0, pages: 1, enter: null, reveal: null, points: [], why: null, ...o });
const pieces = (o: { piece: number }[]) => o.map((s) => s.piece).join("");

describe("trieuse : ordre des diapositives", () => {
  const four = startOrder([slide(), slide(), slide(), slide()]);
  it("déplace devant, derrière et à la fin", () => {
    expect(pieces(moveSlide(four, 0, 2))).toBe("1023");
    expect(pieces(moveSlide(four, 3, 0))).toBe("3012");
    expect(pieces(moveSlide(four, 0, 4))).toBe("1230");
    for (const [a, b] of [[1, 1], [1, 2], [9, 0]] as const) expect(moveSlide(four, a, b)).toBe(four);
  });
  it("copie, cache, et sait quoi peut être enlevé", () => {
    const twice = repeatSlide(four, 1);
    expect(pieces(twice)).toBe("01123");
    expect([0, 1, 2, 3].map((k) => isCopy(twice, k))).toEqual([false, false, true, false]);
    expect(toggleSlide(four, 2).map((s) => s.hidden)).toEqual([false, false, true, false]);
    expect(sameOrder(toggleSlide(toggleSlide(four, 2), 2), four)).toBe(true);
  });
  it("un réglage au milieu est un mur", () => {
    const deck = [slide(), slide({ title: "mur", settings: true }), slide(), slide()], o = startOrder(deck);
    expect(blockedBy(moveSlide(o, 2, 4), deck)).toBeNull();
    expect(blockedBy(moveSlide(o, 0, 3), deck)?.title).toBe("mur");
    expect(blockedBy(moveSlide(o, 1, 0), deck)?.title).toBe("mur");
    expect(blockedBy(toggleSlide(o, 1), deck)?.title).toBe("mur");
    expect(blockedBy(repeatSlide(o, 1), deck)).toBeNull();
  });
});

it("une seule alerte par diapositive, même sur plusieurs pages ou étapes", () => {
  expect(fullSlides([{}, {}, { full: "overflow" }, { full: "overflow" }, {}, { full: "small" }])).toEqual([{ kind: "overflow", at: 1, page: 2 }, { kind: "small", at: 5, page: 5 }]);
  expect(fullSlides([{ group: 1, full: "small" }, { group: 1, full: "small" }, { group: 2, full: "small" }])).toHaveLength(2);
  expect(fullSlides([{}, {}])).toEqual([]);
});

it("le numéro annoncé est celui de la trieuse, même après un débordement ou une diapositive cachée", () => {
  const deck = [slide({ page: 0 }), slide({ page: null, hidden: true }), slide({ page: 1, pages: 2 }), slide({ page: 5, pages: 3 }), slide({ page: 6 })];
  expect([0, 1, 3, 5, 6].map((at) => slideNumber(deck, at))).toEqual([1, 2, 3, 3, 4]);
});

describe("réglages d'une diapositive", () => {
  const s = slide({ enter: "fade", points: [{ title: "a", step: 1 }, { title: "b", step: 2 }, { title: "c", step: 1 }] });
  it("les clics se suivent sans trou", () => {
    expect(ranks([1, 5, 3, 3])).toEqual([1, 3, 2, 2]);
    expect(ranks([4, 4])).toEqual([2, 2]);
    expect(ranks([])).toEqual([]);
  });
  it("seul ce qui change est donné au moteur", () => {
    expect(changesOf([s], {})).toEqual([]);
    expect(changesOf([s], { 0: { enter: "fade", steps: [1, 7, 1] } })).toEqual([]);
    expect(changesOf([slide(), s], { 1: { enter: "", reveal: "zoom", steps: [1, 2, 3] } })).toEqual([{ piece: 1, enter: "", reveal: "zoom", steps: [1, 2, 3] }]);
    expect(changesOf([slide()], { 0: { enter: "" } })).toEqual([]);
    expect(withSettings(s, { enter: "" }).enter).toBeNull();
  });
});

it("remplacement le plus petit possible", () => {
  for (const [a, b] of [["abc", "axc"], ["aaa", "aa"], ["", "x"], ["x", ""], ["même", "même"], ["ab", "abab"]] as const) {
    const c = changeOf(a, b);
    expect(a.slice(0, c.from) + c.insert + a.slice(c.to)).toBe(b);
  }
  expect(changeOf("debut milieu fin", "debut autre fin")).toEqual({ from: 6, to: 12, insert: "autre" });
});

describe("thèmes", () => {
  const light = (c: string) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, k) => s + v * [0.2126, 0.7152, 0.0722][k]!, 0);
  const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
  it("toujours lisibles", () => {
    for (const d of THEMES) {
      expect(contrast(d.ink, d.background), `${d.id} texte`).toBeGreaterThan(10);
      expect(contrast(d.accent, d.background), `${d.id} titres`).toBeGreaterThan(3.8);
      expect(contrast("#ffffff", d.accent), `${d.id} blanc sur la couleur`).toBeGreaterThan(3.8);
    }
  });
  it("prend une police de l'ordinateur, sinon celle du document", () => {
    const keep = { footer: "numero", size: null, title_size: 30 } as const;
    expect(choiceOf(THEMES[0]!, ["Arial", "segoe ui"], keep)).toMatchObject({ font: "segoe ui", footer: "numero", title_size: 30 });
    expect(choiceOf(THEMES[0]!, [], keep).font).toBeNull();
  });
  it("relit theme.typ, même retouché ou venu de Windows", () => {
    const text = '// x\n#let accent = rgb("#112233") // couleur\n#let fond = rgb("#FFFFFF")\n#let encre = rgb("#000000") // t\n#let police = ("Segoe UI", "Libertinus Serif") // p\n#let taille = none // t\n#let taille-titres = 40pt\n#let style-titres = "trait" // "simple", "trait"\n#let bas-de-page = "aucun" // x\n#let titre-ouvre = true\n';
    const want = { accent: "#112233", background: "#FFFFFF", ink: "#000000", font: "Segoe UI", size: null, title_size: 40, titles: "trait", footer: "aucun" };
    expect(readTheme(text)).toEqual(want);
    expect(readTheme(text.replace(/\n/g, "\r\n"))).toEqual(want);
    expect(readTheme('#let accent = red')).toBeNull();
  });
  it("garde le bas de page du document s'il en a un", () => {
    expect(firstFooter(readFileSync("crates/typhive-core/templates/slides/main.typ", "utf8"))).toBe("document");
    expect(firstFooter('#set page(paper: "presentation-16-9")')).toBe("titre-numero");
  });
});

it("apparition pas à pas : une diapositive cachée reste à part", () => {
  const doc = "= A\n- un\n\n/* [diapositive cachée]\n= B\n- deux\n*/\n\n= C\n";
  const r = stepsEdit(doc, 8)!;
  expect(doc.slice(0, r.from) + r.insert + doc.slice(r.to)).toMatch(/^#pas-a-pas\[\n= A[\s\S]*\]\n\n\/\* \[diapositive cachée\]\n= B\n- deux\n\*\/\n\n= C\n$/);
  expect(stepsEdit(doc, doc.indexOf("- deux"))).toBeNull();
});

describe("écriture", () => {
  const ROOT = "C:/projets/expose", TEXT = "= A\n\n= B\n";
  const out = (o: Partial<CompileOutput>) => ({ ok: true, superseded: false, pages: [], diagnostics: [], ms: 0, words: 0, files: [], ...o }) as CompileOutput;
  const deck: DeckView = { file: "main.typ", text: TEXT, slides: [slide(), slide()], makers: {} };
  let disk: ReturnType<typeof installFakeApi>;
  beforeEach(() => {
    disk = installFakeApi({ "main.typ": TEXT });
    const project = { root: ROOT, name: "expose", main: "main.typ", compileMode: "main", active: "main.typ", tabs: ["main.typ"], buffers: { "main.typ": TEXT }, saved: { "main.typ": TEXT }, rev: {}, tree: [], compile: { pages: [], diagnostics: [], busy: false, done: true } } as unknown as Project;
    useStore.setState({ panes: [ROOT], focus: 0, projects: { [ROOT]: project }, toasts: [], readOnly: {}, modal: null });
    vi.spyOn(api, "deckArrange").mockResolvedValue([{ file: "main.typ", before: TEXT, after: "= B\n\n= A\n" }]);
  });
  afterEach(async () => { await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, toasts: [] }); });
  const text = () => useStore.getState().projects[ROOT]!.buffers["main.typ"];

  it("range les diapositives quand le résultat compile", async () => {
    const check = vi.spyOn(api, "checkCompile").mockResolvedValue(out({}));
    expect(await saveDeck(ROOT, deck, [{ piece: 1, hidden: false }, { piece: 0, hidden: false }])).toBeNull();
    expect(check.mock.calls[0]![0].overlay["main.typ"]).toBe("= B\n\n= A\n");
    expect(text()).toBe("= B\n\n= A\n");
  });
  it("n'écrit rien si cet ordre ne compile pas, si le texte a bougé, ou en lecture seule", async () => {
    const check = vi.spyOn(api, "checkCompile").mockResolvedValue(out({ ok: false, diagnostics: [{ severity: "error", message: "unknown variable: x", file: null, line: 1, column: 1, end_line: 1, end_column: 1, hints: [] }] }));
    expect(await saveDeck(ROOT, deck, [])).toContain("ne compile plus");
    check.mockResolvedValue(out({}));
    vi.spyOn(api, "deckArrange").mockResolvedValue([{ file: "main.typ", before: "= Ancien", after: "= B" }]);
    expect(await saveDeck(ROOT, { ...deck, text: "= Ancien" }, [])).toContain("a changé entre-temps");
    vi.spyOn(api, "deckRead").mockResolvedValue({ ...deck, text: "= Ancien" });
    await expect(readDeck(ROOT)).rejects.toThrow("a changé");
    expect(text()).toBe(TEXT);
    useStore.setState({ readOnly: { [ROOT]: true } as never });
    expect(await cutSlide(ROOT, 0)).toBe(false);
    expect(text()).toBe(TEXT);
  });
  // Seen while trying it: the engine reported the slide, and the interface lost it on the way.
  it("l'alerte du moteur arrive jusqu'à la page affichée", async () => {
    vi.spyOn(api, "compile").mockResolvedValue(out({ pages: [{ index: 0, width: 842, height: 474, hash: "a" }, { index: 1, width: 842, height: 474, hash: "b", full: "overflow" }] }));
    requestCompile(ROOT, true);
    await sleep(60);
    expect(fullSlides(useStore.getState().projects[ROOT]!.compile.pages)).toEqual([{ kind: "overflow", at: 0, page: 1 }]);
  });
  it("l'effet propre à une diapositive arrive aussi, sans que la page change", async () => {
    const page = { index: 0, width: 842, height: 474, hash: "a" };
    const compile = vi.spyOn(api, "compile").mockResolvedValue(out({ pages: [page] }));
    requestCompile(ROOT, true);
    await sleep(60);
    compile.mockResolvedValue(out({ pages: [{ ...page, enter: "wipe", reveal: "zoom" }] }));
    requestCompile(ROOT, true);
    await sleep(60);
    expect(useStore.getState().projects[ROOT]!.compile.pages[0]).toMatchObject({ enter: "wipe", reveal: "zoom" });
  });
  it("règle une diapositive : le fichier d'aide d'abord s'il manque, puis le document", async () => {
    vi.spyOn(api, "checkCompile").mockResolvedValue(out({}));
    const arrange = vi.spyOn(api, "deckArrange").mockResolvedValue([{ file: "diapo.typ", before: "", after: "// aide\n" }, { file: "main.typ", before: TEXT, after: "#pas-a-pas[]" }]);
    expect(await saveDeck(ROOT, deck, [], [{ piece: 0, steps: [2] }])).toBeNull();
    expect(arrange.mock.calls[0]![2]).toEqual([{ piece: 0, steps: [2] }]);
    expect(disk.files.get("diapo.typ")).toBe("// aide\n");
    expect(text()).toBe("#pas-a-pas[]");
  });
  it("pose un thème : le fichier d'abord, puis le document", async () => {
    vi.spyOn(api, "themePlan").mockResolvedValue([{ file: "main.typ", before: TEXT, after: "#show: theme\n" + TEXT }, { file: "theme.typ", before: "", after: "#let accent = red\n" }]);
    expect(await setTheme(ROOT, {} as ThemeChoice)).toBe(true);
    expect(disk.files.get("theme.typ")).toBe("#let accent = red\n");
    expect(text()).toBe("#show: theme\n" + TEXT);
  });
});
