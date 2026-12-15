// Compilation d'essai des modifications de l'IA, avant « Accepter ».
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
 * Faux compilateur : regarde TOUT le projet (fichiers + textes en mémoire), comme le vrai. Erreur si une référence
 * @x n'a pas d'étiquette <x> quelque part, ou si un #import vise un fichier absent. Comme le vrai, il ne lit que le fichier
 * demandé et ceux qu'il inclut, et dit lesquels.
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
    expect(calls.length).toBe(1); // une seule compilation quand tout va bien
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
    expect(r).toEqual([null]); // compilé tout seul, ce chapitre n'a que ce renvoi en suspens
  });

  it("le document avait déjà une erreur, toujours là : on ne prétend pas qu'il compile", async () => {
    const unsaved = { "main.typ": '#import "absent.typ": x\nTexte.\n' };
    const { r } = await run(block("main.typ", "Texte.", "Autre texte."), [], unsaved);
    expect(r).toEqual([false]);
    expect((await run(block("main.typ", '#import "absent.typ": x', ""), [], unsaved)).r).toEqual([null]); // erreur réparée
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
    expect(html).toContain("✗ Essai raté : avec cette modification, le document ne compile plus (a.typ:1 : label `&lt;tab:absent&gt;` does not exist).");
    expect(html).toContain('data-check="ok"');
    expect(html).toContain("Demander à l&#x27;IA de corriger");
  });

  it("accepter une modification qui casse l'essai demande d'abord ; une qui passe s'accepte sans question", async () => {
    installMemoryStorage();
    // Pas de discussion rangée : rien à demander (aucun résultat d'essai connu).
    expect(await mayAccept("C:/inconnu", reviewKey("c", 1, 0))).toBe(true);
    let data = newChat(loadChats("C:/p"));
    const id = data.current!;
    data = addMsg(data, id, { role: "user", content: "ajoute une référence au tableau" });
    data = addMsg(data, id, { role: "assistant", content: reply.content });
    saveChats("C:/p", setChecks(data, id, 1, reply.checks));
    expect(await mayAccept("C:/p", reviewKey(id, 1, 1))).toBe(true); // essai réussi : pas de question
    for (const answer of [false, true]) {
      const asked = mayAccept("C:/p", reviewKey(id, 1, 0));
      await answerModal(answer);
      expect(await asked).toBe(answer); // « Non » : rien n'est appliqué ; « Accepter quand même » : appliqué
    }
    expect(useStore.getState().modal).toBeNull();
  });

  it("chaque nouvelle phrase est traduite", () => {
    for (const k of [
      "Le document ne compilera plus", "La compilation d'essai a échoué avec cette modification :\n{err}\n\nL'accepter quand même ?", "Accepter quand même",
      "✓ Essai réussi : le document compile avec cette modification.", "✓ Essai réussi : le document compile avec toutes ces modifications.", "✗ Essai raté : avec cette modification, le document ne compile plus ({err}).",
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
    expect(a).toMatch(/data-model[^>]*>.*gemini-flash-lite-latest/);
  });
});
