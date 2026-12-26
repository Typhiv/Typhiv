// Continuing repeated edits (lib/next-edit.ts, lib/cm-next-edit.ts) and asking the AI (actions/next-edit.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState, Text, type TransactionSpec } from "@codemirror/state";
import { history, undo } from "@codemirror/commands";
import { api } from "../api";
import { forgetNextEdit, nextEditAi } from "../actions/next-edit";
import { emptyProject, useStore } from "../store";
import { acceptNext, editsOf, nextEdit, nextShown, showNext, trail } from "./cm-next-edit";
import { aiQuestion, diffLine, nextRepeats, readAi, sameBalance, type LineEdit } from "./next-edit";
import { setLocked } from "./readonly";

/** Editor without a screen: `edit(n, text)` edits line n as from the keyboard. */
function editor(doc: string) {
  let s = EditorState.create({ doc, extensions: [history(), nextEdit({ on: () => true, ai: () => null })] });
  const run = (spec: TransactionSpec) => { s = s.update(spec).state; };
  return {
    get s() { return s; }, run,
    text: () => s.doc.toString(),
    edit(n: number, to: string) { const l = s.doc.line(n), d = diffLine(l.text, to); run({ changes: { from: l.from + d.head.length, to: l.from + d.head.length + d.out.length, insert: d.put }, selection: { anchor: l.from + d.head.length + d.put.length }, userEvent: "input.type" }); },
    look() { const f = nextRepeats(s.doc, editsOf(s)); run({ effects: showNext.of(f) }); return f; },
    accept(all = false) { const x = acceptNext(s, all); if (x) run(x); return !!x; },
    undo() { undo({ state: s, dispatch: (tr) => { s = tr.state; } }); },
  };
}
/** Two edits, then all the suggestions accepted. */
function repeat(doc: string, one: [number, string], two: [number, string]): string | null {
  const e = editor(doc);
  e.edit(...one); e.edit(...two);
  if (!e.look()) return null;
  e.accept(true);
  return e.text();
}

const LITANIE = "= Litanies\n\nSeigneur, ayez pitié de nous\nJésus-Christ, ayez pitié de nous\nSeigneur, ayez pitié de nous\nJésus-Christ, écoutez nous\n\nPère Céleste, qui êtes Dieu, ayez pitié de nous\nEsprit Saint, qui êtes Dieu, ayez pitié de nous\n\n#pagebreak()\n";

describe("reconnaître une retouche répétée", () => {
  it("« / » à la fin des lignes d'une litanie : strophe par strophe, jamais les titres, les lignes vides ni le code", () => {
    const e = editor(LITANIE);
    e.edit(3, "Seigneur, ayez pitié de nous /");
    expect(e.look()).toBeNull(); // a single time says nothing
    e.edit(4, "Jésus-Christ, ayez pitié de nous /");
    expect(e.look()!.targets).toHaveLength(2);
    e.accept();
    expect(e.s.doc.line(5).text).toBe("Seigneur, ayez pitié de nous /");
    expect(e.s.doc.lineAt(e.s.selection.main.head).number).toBe(5);
    expect(e.s.field(nextShown)!.targets).toHaveLength(1); // the next one is already there
    e.accept();
    expect(e.s.field(nextShown)).toBeNull();
    expect(e.look()!.targets).toHaveLength(2); // the next stanza
    e.accept(true);
    expect(e.text()).toBe(LITANIE.replace(/(nous)$/gm, "$1 /"));
    expect(e.look()).toBeNull(); // done: the code and the heading do not move
    e.undo(); // "All": a single Ctrl+Z
    expect(e.s.doc.line(8).text).toBe("Père Céleste, qui êtes Dieu, ayez pitié de nous");
    expect(e.s.doc.line(5).text).toMatch(/\/$/);
    expect(e.s.field(trail)).toEqual([]); // after an undo, the same thing is not suggested again
  });

  it("début de ligne, gras, liste, ponctuation, retour à la ligne, une ligne sur deux, en remontant", () => {
    expect(repeat("a b\nc d\ne f\ng h", [1, "- a b"], [2, "- c d"])).toBe("- a b\n- c d\n- e f\n- g h");
    expect(repeat("Un titre\nDeux mots\n Trois", [1, "*Un titre*"], [2, "*Deux mots*"])).toBe("*Un titre*\n*Deux mots*\n *Trois*");
    expect(repeat("- Un\n- Deux\n- Trois\n\nFin.", [1, "- *Un*"], [2, "- *Deux*"])).toBe("- *Un*\n- *Deux*\n- *Trois*\n\nFin.");
    expect(repeat("un,\ndeux,\ntrois,\nquatre", [1, "un ;"], [2, "deux ;"])).toBe("un ;\ndeux ;\ntrois ;\nquatre");
    expect(repeat("un\ndeux\ntrois", [1, "un \\"], [2, "deux \\"])).toBe("un \\\ndeux \\\ntrois \\");
    expect(repeat("a1\nb\na2\nb\na3\nb\na4\nb", [1, "a1 /"], [3, "a2 /"])).toBe("a1 /\nb\na2 /\nb\na3 /\nb\na4 /\nb");
    expect(repeat("un\ndeux\ntrois\nquatre", [4, "quatre /"], [3, "trois /"])).toBe("un /\ndeux /\ntrois /\nquatre /");
    expect(repeat("un  \ndeux\ntrois ", [1, "un /"], [2, "deux /"])).toBe("un /\ndeux /\ntrois / "); // trailing spaces
  });

  it("mot ou réglage remplacé : partout dans le fichier, mots entiers seulement, rien deux fois", () => {
    expect(repeat("#v(1em)\nA\n#v(1em)\nB\n#v(1em)\n#v(11em)", [1, "#v(2em)"], [3, "#v(2em)"])).toBe("#v(2em)\nA\n#v(2em)\nB\n#v(2em)\n#v(11em)");
    expect(repeat("Le cours.\nUn cours.\nDes cours.\nLe parcours.", [1, "Le stage."], [2, "Un stage."])).toBe("Le stage.\nUn stage.\nDes stage.\nLe parcours.");
    expect(repeat("Paul dit\nPaul va\nPaul et Saint Paul", [1, "Saint Paul dit"], [2, "Saint Paul va"])).toBe("Saint Paul dit\nSaint Paul va\nSaint Paul et Saint Paul");
    expect(repeat("la valeur a\nune valeur b\nvaleur c", [1, "la valeurs a"], [2, "une valeurs b"])).toBe("la valeurs a\nune valeurs b\nvaleurs c");
    // Addition in the middle, recognised by what surrounds it.
    expect(repeat("Saint Paul, A\nSaint Paul, B\nSaint Paul, C\nPaul C", [1, "Saint Paul / A"], [2, "Saint Paul / B"])).toBe("Saint Paul / A\nSaint Paul / B\nSaint Paul / C\nPaul C");
  });

  it("dans le doute, rien : retouches différentes, texte nouveau, contexte trop pauvre, bloc de code, lignes éloignées", () => {
    expect(repeat("un\ndeux\ntrois", [1, "un /"], [2, "deux ;"])).toBeNull();
    expect(repeat("\n\ntrois", [1, "un"], [2, "deux"])).toBeNull();
    expect(repeat("ma e b\nla e c\nta e d", [1, "ma e  b"], [2, "la e  c"])).toBeNull();
    expect(repeat("```\nun\ndeux\ntrois\n```", [2, "un /"], [3, "deux /"])).toBeNull();
    expect(repeat(`un\n${"x y\n".repeat(200)}deux\ntrois`, [1, "un /"], [202, "deux /"])).toBeNull();
    expect(nextRepeats(Text.of(["un /"]), [])).toBeNull();
  });

  it("textes au hasard : ce qui est proposé s'applique toujours proprement et ne touche jamais ce qui est déjà fait", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const words = ["Saint", "Paul,", "nous", "#v(1em)", "*gras*", "é😀", "=", "-", "$x$", "", " "];
    for (let k = 0; k < 400; k++) {
      const lines = Array.from({ length: 4 + rnd(12) }, () => Array.from({ length: rnd(5) }, () => words[rnd(words.length)]).join(" "));
      const e = editor(lines.join("\n")), put = [" /", "- ", "*"][rnd(3)]!;
      const change = (n: number) => { const l = e.s.doc.line(n).text; e.edit(n, put === " /" ? l + put : put === "- " ? put + l : `*${l}*`); };
      const a = 1 + rnd(lines.length - 1);
      change(a); change(a + 1);
      for (let round = 0; round < 40; round++) {
        const f = e.look();
        if (!f) break;
        const before = e.text();
        e.accept(true);
        expect(e.text()).not.toBe(before);
        expect(e.text().split("\n")).toHaveLength(lines.length);
        expect(e.text()).not.toMatch(/ \/ \/|\uD83D(?!\uDE00)/);
        expect(round, before).toBeLessThan(39); // never endless
      }
    }
  });
});

describe("affichage", () => {
  it("écrire la fait disparaître ; du texte reçu, une annulation ou un gros changement effacent les retouches retenues", () => {
    const e = editor("un\ndeux\ntrois\nquatre\ncinq");
    e.edit(1, "un /"); e.edit(2, "deux /");
    e.look();
    e.run({ changes: { from: 0, insert: "x" }, userEvent: "input.type" });
    expect(e.s.field(nextShown)).toBeNull();
    expect(e.s.field(trail).length).toBeGreaterThan(0);
    e.run({ changes: { from: 0, insert: "reçu d'un collègue " } });
    expect(e.s.field(trail)).toEqual([]);
    e.edit(1, "un /");
    e.run({ changes: [1, 2, 3, 4].map((n) => ({ from: e.s.doc.line(n).from, insert: "." })), userEvent: "input" });
    expect(e.s.field(trail)).toEqual([]);
  });
  it("les retouches suivent le texte quand des lignes arrivent au-dessus, et une ligne reprise garde son texte de départ", () => {
    const e = editor("un\ndeux\ntrois");
    e.edit(1, "un ."); e.edit(1, "un /");
    e.run({ changes: { from: 0, insert: "titre\n\n" }, userEvent: "input.paste" });
    e.edit(4, "deux /");
    expect(editsOf(e.s)).toEqual([{ line: 3, before: "un", after: "un /" }, { line: 4, before: "deux", after: "deux /" }]);
    expect(e.look()!.targets).toHaveLength(1);
  });
});

describe("avec l'IA", () => {
  const doc = Text.of(["= Titre", "#cadre(rouge)[A]", "#cadre(rouge)[B]", "  #cadre(rouge)[C]", "Du texte.", ""]);
  const edits: LineEdit[] = [{ line: 2, before: "#cadre(bleu)[A]", after: "#cadre(rouge)[A]" }];
  it("question : le passage et les retouches ; du texte nouveau ne la déclenche pas ; taille limitée", () => {
    const q = aiQuestion(doc, edits)!;
    expect(q).toMatchObject({ first: 1, last: 6 });
    expect(q.question).toContain("avant : #cadre(bleu)[A]");
    expect(q.question).toContain("4|   #cadre(rouge)[C]");
    expect(aiQuestion(doc, [{ line: 5, before: "", after: "Du texte." }])).toBeNull();
    expect(aiQuestion(doc, [])).toBeNull();
    const big = Text.of(Array.from({ length: 5000 }, (_, i) => `Ligne ${i} ${"mot ".repeat(40)}`));
    const far = aiQuestion(big, [{ line: 2500, before: "a", after: "b" }])!;
    expect(far.question.length).toBeLessThan(8000);
    expect(far.first).toBeGreaterThan(2460);
  });
  it("réponse : seulement des lignes du passage, peu changées, sans casser le code ni défaire sa retouche", () => {
    const read = (r: string) => readAi(r, doc, { first: 1, last: 5 }, edits);
    expect(read("3| #cadre(rouge, 2pt)[B]\n4| #cadre(rouge, 2pt)[C]")).toEqual([
      [{ from: doc.line(3).from + 12, to: doc.line(3).from + 12, insert: ", 2pt" }],
      [{ from: doc.line(4).from + 14, to: doc.line(4).from + 14, insert: ", 2pt" }], // the indentation is kept
    ]);
    for (const r of ["RIEN", "", "2| #cadre(bleu)[A]", "99| x", "3| #cadre(rouge)[B]", "3| #cadre(rouge[B]", "5| Une phrase qui n'a plus rien à voir avec l'autre.", "3| ", "Voici la suite : change tout"]) expect(read(r), r).toEqual([]);
    expect(sameBalance("*a*", "*a")).toBe(false);
  });

  const ROOT = "C:/Projets/suite", initial = useStore.getState();
  const prefs = (p: Record<string, unknown>) => useStore.setState((s) => ({ online: true, settings: { ...s.settings, prefs: { aiEnabled: true, aiProvider: "gemini", nextEditAi: true, ...p } }, projects: { [ROOT]: { ...emptyProject(ROOT), tree: [] } } }));
  beforeEach(() => { forgetNextEdit(); vi.spyOn(api, "aiStop").mockResolvedValue(true); vi.spyOn(api, "logEvent").mockResolvedValue(undefined as never); });
  afterEach(() => { setLocked(ROOT, false); useStore.setState({ projects: initial.projects, settings: initial.settings, online: initial.online }); vi.restoreAllMocks(); });

  it("désactivée au départ, et muette quand l'IA n'a pas le droit de lire le fichier", () => {
    const may = (p: Record<string, unknown>) => { prefs(p); return !!nextEditAi(ROOT, "main.typ"); };
    expect(may({})).toBe(true);
    for (const p of [{ nextEditAi: undefined }, { nextEdit: false }, { aiEnabled: false }, { aiScope: "none" }, { aiScope: "picked" }, { aiScope: "picked", aiPicked: { [ROOT]: ["autre.typ"] } }, { aiProvider: "web" }]) expect(may(p), JSON.stringify(p)).toBe(false);
    expect(may({ aiScope: "picked", aiPicked: { [ROOT]: ["main.typ"] } })).toBe(true);
    useStore.setState({ online: false });
    expect(nextEditAi(ROOT, "main.typ")).toBeNull();
    prefs({}); setLocked(ROOT, true);
    expect(nextEditAi(ROOT, "main.typ")).toBeNull();
  });
  it("rien du projet n'est joint ; reprendre l'écriture arrête la demande ; après une panne, silence", async () => {
    prefs({});
    const chat = vi.spyOn(api, "aiChat").mockResolvedValue("RIEN");
    const go = new AbortController();
    expect(await nextEditAi(ROOT, "main.typ")!("question", go.signal)).toBe("RIEN");
    expect(chat.mock.calls[0]![0]).toMatchObject({ scope: "none", rootPath: null, unsaved: {}, quick: true, messages: [{ role: "user", content: "question" }] });
    expect(await nextEditAi(ROOT, "main.typ")!("encore", go.signal)).toBe(""); // too early: quota spared
    expect(chat).toHaveBeenCalledTimes(1);
    forgetNextEdit();
    let fail!: (e: Error) => void;
    chat.mockImplementation(() => new Promise((_, no) => { fail = no; }));
    const wait = nextEditAi(ROOT, "main.typ")!("q", go.signal);
    go.abort();
    expect(api.aiStop).toHaveBeenCalledTimes(1);
    fail(new Error("Réponse arrêtée."));
    expect(await wait).toBe("");
    expect(nextEditAi(ROOT, "main.typ")).not.toBeNull(); // a stop is not a failure
    forgetNextEdit();
    chat.mockRejectedValue(new Error("Quota atteint"));
    expect(await nextEditAi(ROOT, "main.typ")!("q", new AbortController().signal)).toBe("");
    expect(nextEditAi(ROOT, "main.typ")).toBeNull();
  });
});

describe("vitesse", () => {
  it("un livre de 20 000 lignes : la frappe ne coûte presque rien, la recherche non plus", () => {
    const lines = Array.from({ length: 20_000 }, (_, i) => (i % 9 ? `Phrase ${i} avec un cours et quelques mots de plus, pour faire long.` : ""));
    const time = (ext: boolean) => {
      let s = EditorState.create({ doc: lines.join("\n"), extensions: ext ? [nextEdit({ on: () => true, ai: () => null })] : [] });
      const at = s.doc.line(10_001).to, t0 = performance.now();
      for (let i = 0; i < 2000; i++) s = s.update({ changes: { from: at + i, insert: "a" }, userEvent: "input.type" }).state;
      return (performance.now() - t0) / 2000;
    };
    time(true); time(false);
    const without = time(false), withIt = time(true);
    const e = editor(lines.join("\n"));
    e.edit(2, lines[1]!.replace("cours", "stage")); e.edit(3, lines[2]!.replace("cours", "stage"));
    const t0 = performance.now();
    expect(e.look()!.targets).toHaveLength(300);
    const look = performance.now() - t0;
    console.log(`VITESSE par lettre : ${without.toFixed(4)} ms sans, ${withIt.toFixed(4)} ms avec ; recherche : ${look.toFixed(1)} ms`);
    expect(withIt - without).toBeLessThan(0.5);
    expect(look).toBeLessThan(150);
  });
});
