// Trial compilation of the AI's changes, before "Accept".
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CompileOutput, CompileRequest, Diag } from "../api";
import { AiBubbleForTest } from "../panels/AiPanel";
import { onlyCompiling, trialChecks, newErrors, type EditCheck } from "./ai-check";
import { parseEdits, removeEdits } from "./ai-edits";
import { mayAccept, reviewKey } from "./ai-review";
import { EN as en } from "../i18n/en";
import { DE as de } from "../i18n/de";
import { answerModal, installMemoryStorage } from "./fake-api";
import { loadChats, newChat, addMsg, saveChats, setChecks } from "./ai";
import { useStore } from "../store";

const FILES: Record<string, string> = {
  "main.typ": '#include "resultats.typ"\n',
  "resultats.typ": "= Résultats\n#figure(table(columns: 2, [a], [b]), caption: [Mesures]) <tab:mesures>\nTexte.\n",
};
const diag = (file: string, message: string, line = 1): Diag => ({ severity: "error", file, line, column: 1, end_line: line, end_column: 2, message, hints: [] });

/**
 * Fake compiler: looks at the WHOLE project (files + texts in memory), like the real one. Error if a reference
 * @x has no label <x> anywhere, or if an #import targets a missing file. Like the real one, it only reads the requested
 * file and those it includes, and says which ones.
 */
function fakeCompile(calls: CompileRequest[]) {
  return async (req: CompileRequest): Promise<CompileOutput> => {
    calls.push(req);
    const disk: Record<string, string> = { ...FILES, ...req.overlay };
    const all: Record<string, string> = {};
    const visit = (f: string) => { if (f in all || !(f in disk)) return; all[f] = disk[f]!; for (const m of disk[f]!.matchAll(/#include "([^"]+)"/g)) visit(m[1]!); };
    visit(req.main);
    const labels = new Set(Object.values(all).flatMap((t) => [...t.matchAll(/<([\w:-]+)>/g)].map((m) => m[1]!)));
    const diagnostics: Diag[] = [];
    for (const [f, t] of Object.entries(all)) {
      for (const m of t.matchAll(/@([\w:-]*\w)/g)) if (!labels.has(m[1]!)) diagnostics.push(diag(f, `label \`<${m[1]}>\` does not exist in the document`));
      for (const m of t.matchAll(/#import "([^"]+)"/g)) if (!(m[1]! in disk)) diagnostics.push(diag(f, `file not found (searched at ${m[1]})`));
    }
    return { ok: !diagnostics.length, superseded: false, pages: [], diagnostics, ms: 1, words: 0, files: Object.keys(all) };
  };
}
const block = (file: string, a: string, b: string) => `<<<<<<< ${file}\n${a}\n=======\n${b}\n>>>>>>>`;
const run = (reply: string, states: ("todo" | "ok" | "no")[] = [], unsaved: Record<string, string> = {}) => {
  const calls: CompileRequest[] = [];
  const edits = parseEdits(reply).edits;
  return trialChecks({ root: "C:/p", main: "main.typ", unsaved, edits, states, read: async (f) => FILES[f] ?? null, compile: fakeCompile(calls) }).then((r) => ({ r, calls }));
};

describe("compilation d'essai avant d'accepter", () => {
  it("une modification qui cite un tableau EXISTANT passe", async () => {
    const { r, calls } = await run(block("resultats.typ", "Texte.", "Voir le @tab:mesures."));
    expect(r).toEqual([null]);
    expect(calls.length).toBe(1); // a single compilation when all goes well
    expect(calls[0]!.overlay["resultats.typ"]).toContain("Voir le @tab:mesures.");
  });

  it("un tableau ou un fichier importé qui n'existe pas : la modification fautive est désignée, pas les autres", async () => {
    const reply = [
      block("resultats.typ", "Texte.", "Comme le montre le @tab:rendement."),
      block("main.typ", '#include "resultats.typ"', '#import "outils.typ": joli\n#include "resultats.typ"'),
      block("resultats.typ", "= Résultats", "= Résultats obtenus"),
    ].join("\n");
    const { r } = await run(reply);
    expect(r[0]).toMatch(/^resultats\.typ:1 : label `<tab:rendement>` does not exist/);
    expect(r[1]).toMatch(/^main\.typ:1 : file not found \(searched at outils\.typ\)/);
    expect(r[2]).toBeNull();
  });

  it("une erreur qui existait déjà avant n'est pas reprochée à l'IA", async () => {
    const unsaved = { "resultats.typ": FILES["resultats.typ"]! + "Voir @fig:absente.\n" };
    const { r } = await run(block("resultats.typ", "= Résultats", "= Résultats obtenus"), [], unsaved);
    expect(r).toEqual([null]); // compiled on its own, this chapter only has that pending reference
  });

  it("le document avait déjà une erreur, toujours là : on ne prétend pas qu'il compile", async () => {
    const unsaved = { "main.typ": '#import "absent.typ": x\nTexte.\n' };
    const { r } = await run(block("main.typ", "Texte.", "Autre texte."), [], unsaved);
    expect(r).toEqual([false]);
    expect((await run(block("main.typ", '#import "absent.typ": x', ""), [], unsaved)).r).toEqual([null]); // error repaired
  });

  it("fichier que le document principal n'utilise pas : essayé tout seul, son erreur est vue", async () => {
    FILES["brouillon.typ"] = "= Idées\n";
    try {
      expect((await run(block("brouillon.typ", "= Idées", '#import "rien.typ": y'))).r).toEqual([expect.stringMatching(/^brouillon\.typ:1 : file not found/)]);
      expect((await run(block("brouillon.typ", "= Idées", "= Mes idées"))).r).toEqual([null]);
    } finally { delete FILES["brouillon.typ"]; }
  });

  it("un tableau créé par une modification et cité par une autre : ensemble, ça compile", async () => {
    const reply = [
      block("resultats.typ", "Texte.", "Texte.\n#figure(table(columns: 1, [x]), caption: [Rendement]) <tab:rendement>"),
      block("main.typ", '#include "resultats.typ"', '#include "resultats.typ"\nVoir @tab:rendement.'),
    ].join("\n");
    const { r } = await run(reply);
    expect(r).toEqual([null, null]);
  });

  it("déjà décidées, introuvables ou pas du texte : pas d'essai", async () => {
    const reply = [block("resultats.typ", "Texte.", "@tab:absent"), block("resultats.typ", "n'existe pas", "x"), block("images/a.png", "", "x")].join("\n");
    const { r, calls } = await run(reply, ["no"]);
    expect(r).toEqual([undefined, undefined, undefined]);
    expect(calls).toEqual([]);
  });

  describe("beaucoup de modifications, une seule mauvaise", () => {
    const many = (n: number, bad: Record<number, string>) => {
      const lines = Array.from({ length: n }, (_, i) => `Ligne numéro ${i}.`);
      return { text: lines.join("\n") + "\n", reply: lines.map((l, i) => block("long.typ", l, bad[i] ?? `Ligne corrigée ${i}.`)).join("\n") };
    };
    const go = async (n: number, bad: Record<number, string>) => {
      const x = many(n, bad);
      FILES["long.typ"] = x.text; FILES["main.typ"] = '#include "resultats.typ"\n#include "long.typ"\n';
      try { return await run(x.reply); } finally { delete FILES["long.typ"]; FILES["main.typ"] = '#include "resultats.typ"\n'; }
    };

    it("seule la fautive est désignée, sans compiler trente fois", async () => {
      const { r, calls } = await go(30, { 17: "Voir @tab:absent." });
      expect(r.flatMap((c, i) => (c === null ? [] : [i]))).toEqual([17]);
      expect(r[17]).toContain("tab:absent");
      expect(calls.length).toBeLessThan(16);
    });

    it("trois fautives éparpillées : les vingt-sept autres restent", async () => {
      const { r } = await go(30, { 0: "@tab:a1", 13: "@tab:a2", 29: "@tab:a3" });
      expect(r.flatMap((c, i) => (c === null ? [] : [i]))).toEqual([0, 13, 29]);
    });

    it("une bonne modification qui cite ce qu'une autre ajoute plus loin reste, même à côté d'une mauvaise", async () => {
      const { r } = await go(12, { 1: "Voir @tab:neuf.", 5: "@tab:absent", 11: "#table() <tab:neuf>" });
      expect(r.flatMap((c, i) => (c === null ? [] : [i]))).toEqual([5]);
    });

    it("toutes mauvaises : le nombre de compilations reste limité", async () => {
      const { r, calls } = await go(100, Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i, `@tab:x${i}`])));
      expect(r.every((c) => typeof c === "string")).toBe(true);
      expect(calls.length).toBeLessThan(70);
    });
  });

  it("chacune passe seule, mais pas les deux ensemble : la première reste", async () => {
    const edits = parseEdits([block("main.typ", '#include "resultats.typ"', '#include "resultats.typ"\nUn.'), block("resultats.typ", "Texte.", "Deux.")].join("\n")).edits;
    const compile = async (req: CompileRequest): Promise<CompileOutput> => {
      const clash = !!req.overlay["main.typ"] && !!req.overlay["resultats.typ"];
      return { ok: !clash, superseded: false, pages: [], diagnostics: clash ? [diag("main.typ", "conflit")] : [], ms: 1, words: 0, files: ["main.typ", "resultats.typ"] };
    };
    expect(await trialChecks({ root: "C:/p", main: "main.typ", unsaved: {}, edits, states: [], read: async (f) => FILES[f] ?? null, compile })).toEqual([null, "main.typ:1 : conflit"]);
  });

  it("jamais « ça compile » sans preuve : fichier que rien ne lit, ou qui avait déjà une erreur", async () => {
    FILES["seul.typ"] = '#import "absent.typ": x\nTexte.\n'; FILES["refs.bib"] = "@book{a}\n"; FILES["notes.csv"] = "a,b\n";
    try {
      expect((await run(block("seul.typ", "Texte.", "Autre."))).r).toEqual([false]);       // not read by the document, error already there
      expect((await run(block("notes.csv", "a,b", "a,b,c"))).r).toEqual([false]);          // nothing reads this file
      const read = (files: string[]) => async (): Promise<CompileOutput> => ({ ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0, files });
      const bib = (files: string[]) => trialChecks({ root: "C:/p", main: "main.typ", unsaved: {}, edits: parseEdits(block("refs.bib", "@book{a}", "@book{b}")).edits, states: [], read: async (f) => FILES[f] ?? null, compile: read(files) });
      expect(await bib(["main.typ", "refs.bib"])).toEqual([null]);                         // read by the document: proven
      expect(await bib(["main.typ"])).toEqual([false]);
    } finally { for (const f of ["seul.typ", "refs.bib", "notes.csv"]) delete FILES[f]; }
  });

  it("un nouveau fichier créé par l'IA est compris dans l'essai", async () => {
    const reply = [block("annexe.typ", "", "= Annexe\n@tab:mesures"), block("main.typ", '#include "resultats.typ"', '#include "resultats.typ"\n#include "annexe.typ"')].join("\n");
    const { r, calls } = await run(reply);
    expect(r).toEqual([null, null]);
    expect(calls[0]!.overlay["annexe.typ"]).toBe("= Annexe\n@tab:mesures");
  });

  it("newErrors compare fichier + message (les numéros de ligne bougent)", () => {
    const o = (ds: Diag[]): CompileOutput => ({ ok: !ds.length, superseded: false, pages: [], diagnostics: ds, ms: 0, words: 0 });
    expect(newErrors(o([diag("a.typ", "x", 3)]), o([diag("a.typ", "x", 9), diag("a.typ", "y")]), "main.typ").map((d) => d.message)).toEqual(["y"]);
  });
});

describe("ne montrer que des propositions qui compilent", () => {
  const three = ["Intro.", "Pourquoi : un.", block("a.typ", "x", "1"), "Pourquoi : deux.", block("b.typ", "y", "2"), "Pourquoi : trois.", block("c.typ", "z", "3")].join("\n\n");
  const files = (r: { content: string }) => parseEdits(r.content).edits.map((e) => e.file);
  const gate = (bad: (files: string[]) => EditCheck[], tries = 0, redo: () => Promise<{ content: string } | null> = async () => null) =>
    onlyCompiling({ content: three }, { tries, check: async (r) => bad(files(r)), redo, files, remove: (r, i) => ({ ...r, content: removeEdits(r.content, i) }) });

  it("removeEdits enlève le bloc et son « pourquoi », pas les autres", () => {
    expect(parseEdits(removeEdits(three, [1]))).toEqual({ text: "Intro.", edits: [{ file: "a.typ", search: "x", replace: "1", why: "un." }, { file: "c.typ", search: "z", replace: "3", why: "trois." }] });
    expect(removeEdits(three, [0, 1, 2])).toBe("Intro.");
    const refused = `<<<<<<< ../x.typ\na\n=======\nb\n>>>>>>>\n${block("a.typ", "x", "1")}`;
    expect(removeEdits(refused, [0])).toContain("../x.typ");
  });
  it("une modification retirée en entraîne une autre qui en dépendait", async () => {
    const r = await gate((f) => f.map((x) => (x === "a.typ" ? "A" : x === "b.typ" && !f.includes("a.typ") ? "B" : null)));
    expect([files(r), r.dropped, r.checks]).toEqual([["c.typ"], [{ file: "a.typ", err: "A" }, { file: "b.typ", err: "B" }], [null]]);
  });
  it("essai impossible, ou rien à redire : réponse inchangée ; service en panne pendant la relance : les bonnes restent", async () => {
    expect(await onlyCompiling({ content: three }, { tries: 3, check: async () => null, redo: async () => { throw new Error("non"); }, files, remove: (r) => r })).toEqual({ content: three });
    expect((await gate((f) => f.map(() => null), 3)).content).toBe(three);
    const r = await gate((f) => f.map((x) => (x === "a.typ" ? "A" : null)), 3, async () => { throw new Error("429"); });
    expect(files(r)).toEqual(["b.typ", "c.typ"]);
  });
});

describe("dans le panneau", () => {
  const reply = { role: "assistant" as const, content: [block("a.typ", "x", "@tab:absent"), block("b.typ", "y", "z")].join("\n"), checks: ["a.typ:1 : label `<tab:absent>` does not exist", null] };

  it("l'essai réussi et l'essai raté s'affichent, avec un bouton pour demander à l'IA de corriger", () => {
    const asked: string[] = [];
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: reply, root: "C:/p", chatId: "c", index: 1, onAsk: (q: string) => asked.push(q) }));
    expect(html).toContain('data-check="fail"');
    expect(html).toContain("✗ Casse le document");
    // The error can also be read without a mouse (touch screen): in "Details".
    expect(html.slice(html.indexOf("data-details"))).toContain("a.typ:1 : label `&lt;tab:absent&gt;` does not exist");
    expect(html).toContain("✓ Le document compile");
    expect(html).toContain('data-check="ok"');
    expect(html).toContain("Demander à l&#x27;IA de corriger");
  });

  it("accepter une modification qui casse l'essai demande d'abord ; une qui passe s'accepte sans question", async () => {
    installMemoryStorage();
    // No stored discussion: nothing to ask (no known trial result).
    expect(await mayAccept("C:/inconnu", reviewKey("c", 1, 0))).toBe(true);
    let data = newChat(loadChats("C:/p"));
    const id = data.current!;
    data = addMsg(data, id, { role: "user", content: "ajoute une référence au tableau" });
    data = addMsg(data, id, { role: "assistant", content: reply.content });
    saveChats("C:/p", setChecks(data, id, 1, reply.checks));
    expect(await mayAccept("C:/p", reviewKey(id, 1, 1))).toBe(true); // successful trial: no question
    for (const answer of [false, true]) {
      const asked = mayAccept("C:/p", reviewKey(id, 1, 0));
      await answerModal(answer);
      expect(await asked).toBe(answer); // "No": nothing is applied; "Accept anyway": applied
    }
    expect(useStore.getState().modal).toBeNull();
  });

  it("chaque nouvelle phrase est traduite", () => {
    for (const k of [
      "Le document ne compilera plus", "La compilation d'essai a échoué avec cette modification :\n{err}\n\nL'accepter quand même ?", "Accepter quand même",
      "✓ Le document compile", "✗ Casse le document", "Non vérifié", "Détails", "Modification écartée :",
      "Demander à l'IA de corriger",
      "Ta modification de « {file} » empêche le document de compiler : {err}. Refais-la pour qu'il compile : n'utilise que des étiquettes, images, fichiers et fonctions qui existent dans le projet.",
    ]) {
      expect(en[k], k).toBeTruthy();
      expect(de[k], k).toBeTruthy();
    }
  });
});

describe("pièces jointes et modèle dans les bulles", () => {
  it("la question montre ses pièces jointes ; la réponse montre le modèle qui a répondu", () => {
    const q = renderToStaticMarkup(createElement(AiBubbleForTest, { m: { role: "user", content: "Résume", files: ["C:\\Docs\\cours.pdf", "/tmp/typhive-ia/capture-1.png"] }, root: "C:/p", chatId: "c", index: 0 }));
    expect(q).toContain("cours.pdf");
    expect(q).toContain("capture-1.png");
    expect(q).toContain('title="C:\\Docs\\cours.pdf"');
    const a = renderToStaticMarkup(createElement(AiBubbleForTest, { m: { role: "assistant", content: "Notes sur cours.pdf : …", model: "gemini-flash-lite-latest" }, root: "C:/p", chatId: "c", index: 1 }));
    expect(a).toMatch(/data-details.*data-model[^>]*>.*gemini-flash-lite-latest/);
    expect(a).not.toContain("<details open");
  });
  const bubble = (m: object, onAsk?: () => void) => renderToStaticMarkup(createElement(AiBubbleForTest, { m: { role: "assistant" as const, content: "Voilà.", ...m }, root: "C:/p", chatId: "c", index: 1, onAsk }));
  it("« Détails » : absent s'il n'a rien à dire ; sinon étapes, rattrapages et raison d'un « Non vérifié »", () => {
    expect(bubble({})).not.toContain("data-details");
    const html = bubble({ content: `Voilà.\n${block("a.typ", "x", "y")}`, checks: [false], steps: ["Lit « a.typ »"], fixes: [{ edit: 0, kind: "swapped" }] });
    const at = html.indexOf("data-details");
    expect(html.slice(0, at)).toContain("Non vérifié");
    expect(html.slice(0, at)).not.toMatch(/à l&#x27;envers|a consulté/);
    for (const s of ["data-reason", "Pas vérifiable", 'data-fix="swapped"', "Lit « a.typ »"]) expect(html.slice(at), s).toContain(s);
  });
  it("une fois acceptée, plus rien à vérifier dans « Détails »", () => {
    expect(bubble({ content: block("a.typ", "x", "y"), checks: [false], edits: ["ok"], fixes: [{ edit: 0, kind: "swapped" }] })).not.toContain("data-details");
  });
  it("corrections inutiles : passées sous silence s'il reste une proposition, dites sinon (la réponse semblerait vide)", () => {
    expect(bubble({ useless: 2, content: block("a.typ", "x", "y") })).not.toContain("data-useless");
    expect(bubble({ useless: 2, content: "" })).toContain("Rien à changer");
  });
  it("« Signaler cette réponse » reste visible, hors de « Détails » (exigé par le Microsoft Store)", () => {
    const html = bubble({ model: "m" });
    expect(html.indexOf("data-report")).toBeGreaterThan(html.indexOf("</details>"));
  });
});
