// The AI consulting the project itself: the loop (with a fake model), the tools, and the full path in the panel.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type AiStepRequest, type CompileRequest } from "../api";
import { refsCache } from "./bridge";
import { newFlow } from "./ai-live";
import { AiBubbleForTest, LiveStatusForTest, askAi, heard, forgetModelLimits, stopAi, swapForTest, accessForTest } from "../panels/AiPanel";
import { emptyProject, useStore } from "../store";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";
import { asksPast, isVague, isQuickText, addMsg, earlierFiles, loadChats, newChat, saveChats, type AiMsg, otherModel, presetById, siblingModel, TOO_SLOW, wantsEdit } from "./ai";
import { asksLeave, BREAKS, FAILED, imagesRefused, MAX_STEPS, runAgent, textCalls, toolsRefused, type AgentMsg, type AgentStep, type AgentTool } from "./ai-agent";
import { forgetSlow, RELAY } from "./ai-relay";
import { parseEdits } from "./ai-edits";
import { clearReviews } from "./ai-review";
import { GUIDE_TOPICS, makeTools, toBlock, withProposal, type ToolEnv } from "./ai-tools";
import { installFakeApi, until, type FakeDisk } from "./fake-api";
import { setLocked } from "./readonly";

const say = (text: string): AgentStep => ({ text, calls: [], cut: false, raw: null, tokens: 10 });
const use = (name: string, args: unknown, text = ""): AgentStep => ({ text, calls: [{ id: `id_${name}`, name, args }], cut: false, raw: { de: name }, tokens: 10 });
const tool = (name: string, run: AgentTool["run"]): AgentTool => ({ name, description: "", parameters: {}, label: () => name, run });

/** Fake model: answers in order and keeps what it received. */
function model(...replies: AgentStep[]) {
  const seen: AgentMsg[][] = [];
  return { seen, call: async (m: AgentMsg[]) => { seen.push(m.map((x) => ({ ...x }))); return replies.shift() ?? say("fin"); } };
}
const q: AgentMsg[] = [{ role: "user", content: "?" }];

describe("boucle de l'IA", () => {
  it("exécute les outils, renvoie les résultats, puis les images dans un seul message", async () => {
    const m = model({ text: "Je regarde", calls: [{ id: "a", name: "voir", args: {} }, { id: "b", name: "lire", args: {} }], cut: false, raw: { signature: "S" }, tokens: 5 }, say("Voilà."));
    const steps: string[] = [];
    const r = await runAgent({ messages: q, call: m.call, onStep: (s) => steps.push(s), tools: [tool("voir", async () => ({ text: "page", images: ["PNG"] })), tool("lire", async () => { throw new Error("introuvable"); })] });
    expect(r).toEqual({ text: "Voilà.", tokens: 15, steps: 2, end: "done" });
    expect(steps).toEqual(["voir", "lire"]);
    expect(m.seen[1]!.slice(1)).toEqual([
      { role: "assistant", content: "Je regarde", raw: { signature: "S" } },
      { role: "tool", callId: "a", name: "voir", content: "page" },
      { role: "tool", callId: "b", name: "lire", content: `${FAILED}introuvable` },
      expect.objectContaining({ role: "user", images: ["PNG"] }),
    ]);
  });

  it("outil inconnu ou arguments illisibles : c'est dit à l'IA ; trop souvent, on arrête", async () => {
    const bad = (): AgentStep => ({ text: "", calls: [{ id: "x", name: "lire", args: null, bad: "JSON illisible" }], cut: false, raw: null, tokens: 0 });
    let ran = 0;
    const tools = [tool("lire", async () => { ran++; return "ok"; })];
    const m = model(use("effacer_tout", {}), bad(), say("ok"));
    expect((await runAgent({ messages: q, call: m.call, tools })).end).toBe("done");
    expect(m.seen[1]!.at(-1)!.content).toContain("n'existe pas. Outils : lire");
    expect(m.seen[2]!.at(-1)!.content).toBe(`${FAILED}JSON illisible`);
    expect((await runAgent({ messages: q, call: model(bad(), bad(), bad(), say("x")).call, tools })).end).toBe("stalled");
    expect(ran).toBe(0);
  });

  it("réponse vide ou coupée : un seul nouvel essai", async () => {
    const m = model(say(""), say("Bonjour"));
    expect((await runAgent({ messages: q, call: m.call, tools: [] })).text).toBe("Bonjour");
    expect(m.seen[1]!.at(-1)!.content).toContain("vide");
    expect((await runAgent({ messages: q, call: model(say(""), say("")).call, tools: [] })).end).toBe("stalled");
    let ran = false;
    const cut = { ...use("lire", {}), cut: true };
    await runAgent({ messages: q, call: model(cut, say("ok")).call, tools: [tool("lire", async () => { ran = true; return ""; })] });
    expect(ran).toBe(false); // a truncated call is never executed
    expect(await runAgent({ messages: q, call: model({ ...say("Long texte"), cut: true }).call, tools: [] })).toMatchObject({ text: "Long texte", cut: true });
  });

  it("annonce une modification sans la faire : un seul rappel, sauf si la proposition existe", async () => {
    const claim = say("Je propose de remplacer le titre.");
    const m = model(claim, say("D'accord."));
    expect((await runAgent({ messages: q, call: m.call, tools: [] })).text).toBe("D'accord.");
    expect(m.seen[1]!.at(-1)!.content).toContain("propose_changes");
    expect((await runAgent({ messages: q, call: model(claim, claim, say("x")).call, tools: [] })).steps).toBe(2);
    expect((await runAgent({ messages: q, call: model(claim).call, tools: [], proposed: () => true })).steps).toBe(1);
    expect((await runAgent({ messages: q, call: model(say("La capitale est Berne.")).call, tools: [] })).steps).toBe(1);
  });

  it("modification demandée, réponse qui prétend l'avoir faite (vrai cas NVIDIA) : relancée avec un rappel précis, puis en pleine réflexion", async () => {
    const deep: boolean[] = [], asked: string[] = [];
    const replies = [say("J'ai ajouté le paragraphe demandé. Le tout compile."), use("propose_changes", {}), say("Voilà.")];
    let made = false;
    const tools = [tool("propose_changes", async () => { made = true; return "ok"; })];
    const call = async (m: AgentMsg[], _: unknown, d: boolean) => { deep.push(d); asked.push(m.at(-1)!.content); return replies.shift()!; };
    expect(await runAgent({ messages: q, call, tools, wanted: true, proposed: () => made })).toMatchObject({ text: "Voilà.", end: "done" });
    expect(deep).toEqual([false, false, false]); // it already knows what to change: no long thinking
    // Still nothing: full thinking, only once and for a single step.
    const more: boolean[] = [], list = [say("C'est ajouté."), say("C'est vraiment ajouté."), use("lire", {}), say("Fini.")];
    await runAgent({ messages: q, call: async (_m, _s, d) => { more.push(d); return list.shift()!; }, tools: [tool("lire", async () => "x")], wanted: true, proposed: () => false });
    expect(more).toEqual([false, false, true, false]);
    expect(asked[1]).toContain("AUCUNE modification n'existe");
    // Still nothing after the reminder: we do not insist (some information may be missing).
    const m = model(say("C'est fait."), say("Je ne peux pas."), say("jamais"));
    expect(await runAgent({ messages: q, call: m.call, tools, wanted: true, proposed: () => false })).toMatchObject({ text: "Je ne peux pas.", steps: 2 });
    // "Nothing to correct", or a clarification requested: real answers, no reminder.
    for (const s of ["Rien à corriger.", "Aucune faute dans ce texte.", "Dans quel chapitre ?", "No errors found."]) expect((await runAgent({ messages: q, call: model(say(s)).call, tools, wanted: true, proposed: () => false })).steps, s).toBe(1);
    // Simple question: no reminder.
    expect((await runAgent({ messages: q, call: model(say("C'est un moteur.")).call, tools, proposed: () => false })).steps).toBe(1);
    // Suggestion that breaks the document: the next step thinks harder. Passage copied wrongly: no, it is given back to it.
    for (const [why, more] of [[BREAKS, true], ["modification 1 : `old` est introuvable", false]] as const) {
      const after: boolean[] = [], seq = [use("propose_changes", {}), say("fin")];
      await runAgent({ messages: q, call: async (_m, _s, d) => { after.push(d); return seq.shift()!; }, tools: [tool("propose_changes", async () => `${FAILED}${why}`)] });
      expect(after, why).toEqual([false, more]);
    }
  });

  it("bonne liste, puis « voulez-vous que je les lance ? » (vrai cas NVIDIA) : elle doit proposer tout de suite", async () => {
    let made = false;
    const tools = [tool("propose_changes", async () => { made = true; return { text: "prêt", done: "Voici." }; })];
    const m = model(say("1. Orthographe : asynchrone. 2. Pronom.\nSouhaitez-vous que je lance ces modifications maintenant ?"), use("propose_changes", {}));
    expect(await runAgent({ messages: q, call: m.call, tools, wanted: true, proposed: () => made })).toMatchObject({ text: "Voici.", steps: 2 });
    const asked = m.seen[1]!.at(-1)!.content;
    for (const x of ["vient de Typhiv", "toutes les corrections sûres", "search_project", "permission"]) expect(asked).toContain(x);
    for (const s of ["Voulez-vous que je lance ces modifications ?", "Veux-tu que je les applique ?", "Dois-je continuer ?", "Would you like me to apply them?", "Soll ich die Änderungen vornehmen?"]) expect(asksLeave(s), s).toBe(true);
    // A real choice to make: it is a real question.
    for (const s of ["Voulez-vous 380 V ou 400 V ?", "Dans quel chapitre ?", "Voulez-vous que le tableau soit centré ?", "Rien à corriger."]) expect(asksLeave(s), s).toBe(false);
  });

  it("reconnaît une demande de modification", () => {
    for (const s of ["Ajoute dans l'introduction un long paragraphe", "ajoute-moi un tableau", "peux-tu corriger le titre ?", "remplace l'image", "add a table", "Füge eine Tabelle hinzu"]) expect(wantsEdit(s), s).toBe(true);
    for (const s of ["c'est quoi le glissement ?", "comment ajouter un tableau ?", "explique ce passage", "bonjour", "résume le document"]) expect(wantsEdit(s), s).toBe(false);
  });

  it("s'arrête au nombre maximal d'étapes, avec une vraie réponse", async () => {
    const seen: AgentMsg[][] = [];
    const r = await runAgent({ messages: q, tools: [tool("lire", async () => "x")], call: async (m) => { seen.push([...m]); return seen.length === MAX_STEPS ? say("Bilan.") : use("lire", { n: seen.length }); } });
    expect(seen).toHaveLength(MAX_STEPS);
    expect(r).toMatchObject({ text: "Bilan.", end: "done" });
    expect(seen.at(-1)!.at(-1)!.content).toContain("sans outil");
  });

  it("tourne en rond : le même appel n'est pas refait, et la réponse est exigée", async () => {
    let ran = 0;
    const m = model(use("lire", { f: "a" }), use("lire", { f: "a" }), use("lire", { f: "a" }), say("Voilà."));
    const r = await runAgent({ messages: q, call: m.call, tools: [tool("lire", async () => { ran++; return "x"; })] });
    expect(ran).toBe(1);
    expect(m.seen[2]!.at(-1)!.content).toContain("déjà fait exactement cet appel");
    expect(m.seen[3]!.at(-1)!.content).toContain("sans outil");
    expect(r).toMatchObject({ text: "Voilà.", steps: 4, end: "done" });
  });

  it("réponse donnée avec l'outil : terminé, sans un appel de plus ; sauf si un autre outil a échoué", async () => {
    const ok = tool("proposer", async () => ({ text: "prêt", done: "J'ai corrigé." }));
    const m = model(use("proposer", {}));
    expect(await runAgent({ messages: q, call: m.call, tools: [ok] })).toMatchObject({ text: "J'ai corrigé.", steps: 1, end: "done" });
    const two = model({ text: "", calls: [{ id: "a", name: "rate", args: {} }, { id: "b", name: "proposer", args: {} }], cut: false, raw: null, tokens: 0 }, say("Fin."));
    expect(await runAgent({ messages: q, call: two.call, tools: [ok, tool("rate", async () => { throw new Error("non"); })] })).toMatchObject({ text: "Fin.", steps: 2 });
  });

  it("« Arrêter » coupe entre deux étapes, sans exécuter l'outil", async () => {
    let stop = false, ran = false;
    const r = await runAgent({ messages: q, cancelled: () => stop, tools: [tool("lire", async () => { ran = true; return ""; })], call: async () => { stop = true; return use("lire", {}); } });
    expect(r.end).toBe("stopped");
    expect(ran).toBe(false);
  });

  it("appels écrits dans le texte par un petit modèle", async () => {
    expect(textCalls('Ok <tool_call>{"name":"lire","arguments":{"path":"a"}}</tool_call>')).toEqual({ text: "Ok", calls: [{ id: "texte_0", name: "lire", args: { path: "a" } }] });
    expect(textCalls("<tool_call>pas du json</tool_call>").calls).toEqual([]);
    const m = model(say('<tool_call>{"name":"lire","arguments":{}}</tool_call>'), say("fini"));
    await runAgent({ messages: q, call: m.call, tools: [tool("lire", async () => "CONTENU")] });
    expect(m.seen[1]!.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("CONTENU") });
  });

  it("reconnaît un refus des outils ou des images", () => {
    expect(toolsRefused("x\n--\nHTTP 400 : registry.ollama.ai/gemma does not support tools")).toEqual({ refused: true, known: true });
    expect(toolsRefused("x\n--\nHTTP 404 : No endpoints found that support tool use")).toEqual({ refused: true, known: true });
    expect(toolsRefused("x\n--\nHTTP 400 : Failed to call a function")).toEqual({ refused: true, known: false });
    expect(toolsRefused("Limite atteinte\n--\nHTTP 429 : tools").refused).toBe(false);
    expect(toolsRefused("x\n--\nHTTP 404 : model not found").refused).toBe(false);
    expect(imagesRefused("x\n--\nHTTP 400 : this model does not support image input")).toBe(true);
    expect(imagesRefused("x\n--\nHTTP 400 : max_tokens too large")).toBe(false);
  });
});

// ───────────── tools ─────────────

const ok = { ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0 };
const err = (message: string) => ({ ...ok, ok: false, diagnostics: [{ severity: "error" as const, file: "main.typ", line: 2, column: 1, end_line: 2, end_column: 2, message, hints: ["indice"] }] });

function env(over: Partial<ToolEnv> = {}) {
  const texts: Record<string, string> = { "main.typ": "= Titre\nBonjour.\nMot mot.\n", "intro.typ": "= Intro\nTexte.\n", "secret.typ": "caché Bonjour" };
  const compiled: CompileRequest[] = [];
  const e: ToolEnv = {
    root: "R", main: "main.typ", files: [...Object.keys(texts), "logo.png"], readable: ["main.typ", "intro.typ"], unsaved: {}, readOnly: false,
    read: async (f) => texts[f] ?? null,
    compile: async (r) => { compiled.push(r); return Object.values(r.overlay).some((s) => s.includes("#casse")) ? err("unknown variable: casse") : ok; },
    pageImage: async () => ["PNG", 3], docs: async (d) => (d === "table" ? "# table" : null), guide: async (d) => `guide ${d}`, refs: async () => undefined, outline: async () => [],
    t: (fr, v) => fr.replace(/\{(\w+)\}/g, (_, k: string) => v?.[k] ?? ""), ...over,
  };
  const m = makeTools(e);
  const run = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await m.tools.find((x) => x.name === name)!.run(args);
    return typeof r === "string" ? r : r.text;
  };
  return { ...m, run, compiled, texts };
}
const change = (file: string, old: string, neu: string, why = "parce que") => ({ changes: [{ file, old, new: neu, why }] });

describe("outils de l'IA", () => {
  it("demande l'accès : accordé, refusé (jamais redemandé), anciennes versions, fichier supprimé", async () => {
    const asked: string[] = [];
    let yes = true;
    const commit = { hash: "abcdef1234", short: "abcdef1", subject: "Avant refonte", body: "", author: "Alex", email: "", date: "2026-12-01", tags: [], unpushed: false };
    const past: Partial<ToolEnv> = {
      ask: async (w) => { asked.push(w); return yes; },
      versions: async (f) => (f === "intro.typ" ? [] : [commit]),
      fileAt: async (v, f) => { if (f === "main.typ" || f === "perdu.typ") return `vieux ${f} ${v}\r\nfin`; throw new Error("x"); },
    };
    const a = env({ ...past, readable: ["main.typ", "intro.typ"] });
    expect(await a.run("read_file", { path: "secret.typ" })).toContain("caché");
    expect(await a.run("propose_changes", { ...change("secret.typ", "caché", "montré"), message: "ok" })).toContain("prête");
    expect(await a.run("list_versions")).toBe("abcdef1 | 2026-12-01 | Alex | Avant refonte");
    expect(await a.run("read_version", { path: "main.typ", version: "abcdef1" })).toBe("main.typ (ANCIENNE version abcdef1, pas le texte actuel) :\nvieux main.typ abcdef1\nfin");
    expect(await a.run("read_version", { path: "perdu.typ", version: "abcdef1" })).toContain("vieux perdu.typ");
    expect(await a.run("list_versions", { path: "intro.typ" })).toContain("Aucune version");
    expect(asked).toEqual(["lire et modifier « secret.typ »", "lire les anciennes versions (Git) de ce projet", "lire « perdu.typ », qui a été supprimé"]);
    for (const version of ["--output=x", "HEAD", "abc", ""]) await expect(a.run("read_version", { path: "main.typ", version })).rejects.toThrow("numéro");
    await expect(a.run("read_version", { path: "../hors.typ", version: "abcdef1" })).rejects.toThrow();
    await expect(a.run("read_file", { path: "logo.png" })).rejects.toThrow("pas un fichier texte");

    yes = false; asked.length = 0;
    const b = env({ ...past, readable: ["main.typ"] });
    for (let i = 0; i < 2; i++) {
      await expect(b.run("read_file", { path: "secret.typ" })).rejects.toThrow("N'insiste pas");
      await expect(b.run("list_versions")).rejects.toThrow("refusé");
      await expect(b.run("read_version", { path: "main.typ", version: "abcdef1" })).rejects.toThrow("refusé");
    }
    expect(asked).toHaveLength(2);
    await expect(b.run("search_project", { query: "caché" })).resolves.toContain("Aucun résultat");

    // The user mentioned them: the versions are readable, but not a file that is not allowed.
    asked.length = 0;
    const c = env({ ...past, pastAllowed: true, readable: ["main.typ"] });
    expect(await c.run("read_version", { path: "main.typ", version: "abcdef1" })).toContain("vieux main.typ");
    expect(asked).toEqual([]);
    await expect(c.run("read_version", { path: "secret.typ", version: "abcdef1" })).rejects.toThrow("pas permis");
  });

  it("phrases qui parlent d'anciennes versions", () => {
    for (const q of ["Compare avec l'ancienne version", "remets la version précédente de l'intro", "regarde dans git", "reprends le texte de la version d'hier", "use the previous version", "Zeig die alte Version"]) expect(asksPast(q), q).toBe(true);
    for (const q of ["Corrige la conclusion", "Décris l'historique du moteur", "Quelle version de Typst ?", "une version plus courte", "le rapport avant demain"]) expect(asksPast(q), q).toBe(false);
    expect(isQuickText("corrige l'intro comme dans l'ancienne version", { files: 0 })).toBe(false);
  });

  it("lit et cherche, seulement dans les fichiers permis", async () => {
    const x = env();
    expect(await x.run("read_file", { path: "intro.typ" })).toBe("intro.typ :\n= Intro\nTexte.\n");
    expect(await x.run("read_file", { path: "main.typ", from: 2, to: 2 })).toBe("main.typ, lignes 2 à 2 sur 4 :\nBonjour.");
    await expect(x.run("read_file", { path: "secret.typ" })).rejects.toThrow("n'a pas permis");
    await expect(x.run("read_file", { path: "../autre/mdp.txt" })).rejects.toThrow("n'existe pas");
    await expect(x.run("read_file", { path: "logo.png" })).rejects.toThrow("pas un fichier texte");
    await expect(x.run("read_file", { path: 12 })).rejects.toThrow();
    expect(await x.run("search_project", { query: "BONJOUR" })).toBe("1 résultat(s) : main.typ:2\n\nmain.typ, lignes 1 à 4 sur 4 (texte exact) :\n= Titre\nBonjour.\nMot mot.\n");
    expect(await x.run("search_project", { query: "zzz" })).toContain("Aucun résultat");
    expect(await x.run("typst_docs", { query: "table" })).toBe("# table");
    expect(await x.run("typst_guide", { topic: "tableaux" })).toBe("guide tableaux");
  });

  it("internet : absent si coupé, libre sur les sites Typst, accord demandé ailleurs", async () => {
    expect(env().tools.some((x) => x.name.startsWith("web_"))).toBe(false);
    const asked: string[] = [], got: [string, number, boolean][] = [];
    const web: NonNullable<ToolEnv["web"]> = {
      search: async (q) => `trouvé ${q}`,
      read: async (url, part, allowed) => { got.push([url, part, allowed]); return url.startsWith("https://typst.app/") || allowed ? { ask: null, text: `page ${url}` } : { ask: url, text: "" }; },
    };
    const x = env({ web, ask: async (w) => { asked.push(w); return w.includes("oui.org"); } });
    expect(await x.run("web_search", { query: "odd page" })).toBe("trouvé odd page");
    expect(await x.run("web_read", { url: "https://typst.app/docs/", part: 2 })).toBe("page https://typst.app/docs/");
    expect(got).toEqual([["https://typst.app/docs/", 2, false]]);
    expect(asked).toEqual([]);
    expect(await x.run("web_read", { url: "https://oui.org/a?b=c" })).toBe("page https://oui.org/a?b=c");
    for (let i = 0; i < 2; i++) await expect(x.run("web_read", { url: "https://non.org/" })).rejects.toThrow("N'insiste pas");
    expect(asked).toEqual(["lire la page internet « https://oui.org/a?b=c »", "lire la page internet « https://non.org/ »"]);
    expect(got.filter((g) => g[2]).map((g) => g[0])).toEqual(["https://oui.org/a?b=c"]); // never read without agreement
    await x.run("web_search", { query: "a" });
    await expect(x.run("web_search", { query: "b" })).rejects.toThrow("assez cherché");
  });

  it("un gros fichier est coupé, avec la ligne où reprendre", async () => {
    const x = env({ read: async () => Array.from({ length: 5000 }, (_, i) => `ligne numéro ${i + 1}`).join("\n") });
    const r = await x.run("read_file", { path: "main.typ" });
    expect(r.length).toBeLessThan(24_200);
    expect(r).toMatch(/^main\.typ, lignes 1 à \d+ sur 5000 \(coupé/);
  });

  it("sources, étiquettes et plan : rien des fichiers interdits", async () => {
    const e = (key: string, file: string) => ({ key, kind: "book", title: "T", authors: "A", year: "2020", file, line: 1 });
    const x = env({
      readable: ["main.typ", "refs.bib"],
      refs: async () => ({ entries: [e("oui", "refs.bib"), e("non", "secret.bib")], labels: [["tab:a", "main.typ", 3], ["tab:b", "secret.typ", 1]], missing: [], unused: [], glossary: [], used_bibs: [] }),
      outline: async () => [{ file: "main.typ", level: 1, title: "Titre", line: 1 }, { file: "secret.typ", level: 2, title: "Caché", line: 1 }],
    });
    const r = await x.run("list_references");
    expect(r).toContain("@oui : T, A (2020)");
    expect(r).toContain("<tab:a> (main.typ:3)");
    expect(r).not.toMatch(/non|tab:b/);
    expect(await x.run("get_outline")).toBe("= Titre (main.typ:1)");
  });

  it("une bonne proposition est essayée, puis devient des blocs que le panneau sait lire", async () => {
    const x = env();
    const r = await x.run("propose_changes", { changes: [
      { file: "main.typ", old: "Bonjour.", new: "Bonsoir.", why: "Plus\npoli." },
      { file: "main.typ", old: "Mot mot.\n", new: "", why: "Inutile." },
      { file: "chap/neuf.typ", old: "", new: "= Neuf\n", why: "Nouveau chapitre." },
    ] });
    expect(r).toContain("compile avec elles");
    expect(x.compiled[1]!.overlay).toEqual({ "main.typ": "= Titre\nBonsoir.\n\n", "chap/neuf.typ": "= Neuf" });
    const { text, edits } = parseEdits(withProposal("Voilà.", x.proposal(), "?"));
    expect(text).toBe("Voilà.");
    expect(edits).toEqual([
      { file: "main.typ", search: "Bonjour.", replace: "Bonsoir.", why: "Plus poli." },
      { file: "main.typ", search: "Mot mot.", replace: "", why: "Inutile." },
      { file: "chap/neuf.typ", search: "", replace: "= Neuf", why: "Nouveau chapitre." },
    ]);
  });

  it("ask_user : deux à quatre vraies réponses, et jamais après une proposition", async () => {
    expect(env().tools.some((x) => x.name === "ask_user")).toBe(false);
    const x = env({ mayAsk: true });
    await expect(x.run("ask_user", { question: "Quoi ?", choices: ["A", " A "] })).rejects.toThrow("2 à 4");
    await expect(x.run("ask_user", { question: " ", choices: ["A", "B"] })).rejects.toThrow("vide");
    await expect(x.run("ask_user", { question: "Quoi ?", choices: "A, B" })).rejects.toThrow("2 à 4");
    expect(x.question()).toBeNull();
    await x.run("ask_user", { question: "Quoi ?", choices: ["A", 3, "B\nb", "C", "D", "E"] });
    expect(x.question()).toEqual({ text: "Quoi ?", choices: ["A", "B b", "C", "D"] });
    const y = env({ mayAsk: true });
    await y.run("propose_changes", change("main.typ", "Bonjour.", "Bonsoir."));
    await expect(y.run("ask_user", { question: "Quoi ?", choices: ["A", "B"] })).rejects.toThrow("déjà prêtes");
  });

  it("demandes vagues et demandes claires", () => {
    for (const q of ["fait moi une mise en page propore pour mon texte svp je veux nu truc aéré svp", "Rends mon document plus joli", "améliore la mise en page", "make it look nicer", "Mach das Dokument schöner"]) expect(isVague(q), q).toBe(true);
    for (const q of ["Mets les marges à 3 cm", "améliore la mise en page du tableau", "mise en page sur deux colonnes", "Corrige l'orthographe", "Comment faire une mise en page ?", "Que dit l'intro ?", "Ajoute une page de garde plus belle"]) expect(isVague(q), q).toBe(false);
  });

  it("refuse et explique : passage absent, répété, fichier interdit, chemin dangereux, marques", async () => {
    const x = env();
    const no = (c: object, why: string) => expect(x.run("propose_changes", c as Record<string, unknown>)).rejects.toThrow(why);
    await no(change("main.typ", "Passage qui n'existe nulle part ici", "x"), "introuvable");
    await no(change("main.typ", "ot", "x"), "plusieurs fois");
    expect(x.proposal()).toBeNull();
    const y = env();
    const no2 = (c: object, why: string) => expect(y.run("propose_changes", c as Record<string, unknown>)).rejects.toThrow(why);
    await no2(change("secret.typ", "caché", "x"), "pas permis de toucher");
    await no2(change("../x.typ", "", "x"), "chemin refusé");
    await no2(change(".git/config.txt", "", "x"), "chemin refusé");
    await no2(change("absent.typ", "a", "b"), "n'existe pas");
    await no2(change("main.typ", "Bonjour.", "=======\n"), "ne peut pas commencer");
    await no2({ changes: "n'importe quoi" }, "illisible");
    await no2({}, "vide");
    expect(y.proposal()).toBeNull();
    await expect(env({ readOnly: true }).run("propose_changes", change("main.typ", "Bonjour.", "x"))).rejects.toThrow("lecture seule");
  });

  it("créer un fichier qui porte le nom d'un autre, dans un autre dossier : c'est bien un nouveau fichier", async () => {
    const x = env();
    expect(await x.run("propose_changes", change("annexes/intro.typ", "", "= Annexe"))).toContain("prête(s)");
    expect(parseEdits(x.proposal()!.blocks).edits).toMatchObject([{ file: "annexes/intro.typ", search: "", replace: "= Annexe" }]);
    expect(x.compiled[0]!.overlay).toEqual({ "annexes/intro.typ": "= Annexe" }); // the trial is about the right file
    // A change (and not a creation) with a wrongly guessed folder always finds the existing file.
    await x.run("propose_changes", change("annexes/intro.typ", "Texte.", "Autre texte."));
    expect(parseEdits(x.proposal()!.blocks).edits[0]!.file).toBe("intro.typ");
  });

  it("une erreur de compilation revient à l'IA ; corrigée, seule la bonne version reste", async () => {
    const x = env();
    const r = await x.run("propose_changes", change("main.typ", "Bonjour.", "#casse"));
    expect(r.startsWith(FAILED)).toBe(true);
    expect(r).toContain("main.typ:2 : unknown variable: casse (indice)");
    await x.run("propose_changes", change("main.typ", "Bonjour.", "Bonsoir."));
    expect(x.proposal()!.blocks).toContain("Bonsoir.");
    expect(x.proposal()!.blocks).not.toContain("#casse");
    // Never repaired: after three corrections, we stop and say so.
    const y = env();
    for (let i = 0; i < 3; i++) expect((await y.run("propose_changes", change("main.typ", "Bonjour.", "#casse"))).startsWith(FAILED)).toBe(true);
    expect(await y.run("propose_changes", change("main.typ", "Bonjour.", "#casse"))).toContain("N'essaie plus");
  });

  it("une erreur qui existait déjà n'est pas reprochée à l'IA, mais on ne prétend pas que le document compile", async () => {
    const x = env({ compile: async () => err("ancienne erreur") });
    const r = await x.run("propose_changes", change("main.typ", "Bonjour.", "Bonsoir."));
    expect(r.startsWith(FAILED)).toBe(false);
    expect(r).not.toContain("compile avec elles");
    expect(r).toContain("ancienne erreur");
  });

  it("les chapitres du guide annoncés à l'IA sont ceux du moteur", () => {
    const rust = readFileSync("crates/typhive-core/src/typst_guide.rs", "utf8");
    expect(GUIDE_TOPICS).toEqual([...rust.matchAll(/^        id: "(\w+)"/gm)].map((m) => m[1]));
  });

  it("regarde la page avec la proposition, quatre fois au plus", async () => {
    const asked: [CompileRequest, number][] = [];
    const x = env({ unsaved: { "intro.typ": "non enregistré" }, pageImage: async (r, p) => { asked.push([r, p]); return ["PNG", 3]; } });
    await x.run("view_page", { page: 2, proposal: true }); // no suggestion yet
    expect(asked[0]![0].overlay).toEqual({ "intro.typ": "non enregistré" });
    await x.run("propose_changes", change("main.typ", "Bonjour.", "Bonsoir."));
    expect(await x.run("view_page", { page: 2, proposal: true })).toContain("Page 2 sur 3, avec tes modifications");
    expect(asked[1]![0].overlay["main.typ"]).toContain("Bonsoir.");
    await x.run("view_page", { page: 1 });
    expect(asked[2]![0].overlay["main.typ"]).toBeUndefined();
    await x.run("view_page", {});
    await expect(x.run("view_page", { page: 1 })).rejects.toThrow("assez de pages");
  });

  it("toBlock : suppression, création et retours à la ligne", () => {
    expect(parseEdits(toBlock({ file: "a.typ", old: "x\ny\n", new: "", why: "" })).edits).toEqual([{ file: "a.typ", search: "x\ny", replace: "" }]);
  });
});

// ───────────── in the panel ─────────────

const ROOT = "C:/Projets/agent";
const initial = useStore.getState();
let disk: FakeDisk;
let steps: { req: AiStepRequest; answer: (s: AgentStep) => void; fail: (e: Error) => void }[];
const chat = () => { const d = loadChats(ROOT); return d.chats.find((c) => c.id === d.current)!; };
const last = () => chat().msgs.at(-1)!;
const prefs = (p: Record<string, unknown>) => useStore.setState((s) => ({ settings: { ...s.settings, autosave: false, prefs: { aiEnabled: true, ...p } } }));
const step = async (n: number) => { await until(() => steps.length >= n, `étape ${n}`); return steps[n - 1]!; };
const answered = () => until(() => last().role === "assistant", "réponse de l'IA");

describe("parcours dans le panneau", () => {
  beforeEach(async () => {
    (globalThis as { window?: unknown }).window ??= new EventTarget();
    clearReviews(); forgetModelLimits(); forgetSlow(); Object.assign(RELAY, { after: 10_000, soon: 1_500, pauses: [3_000, 8_000] }); delete refsCache[ROOT];
    disk = installFakeApi({ "main.typ": "= Labo\n\nTexte un.\n", "intro.typ": "= Intro\n\nBonjour.\n", "annexe.typ": "= Annexe\n" });
    steps = [];
    vi.spyOn(api, "aiAgentSystem").mockResolvedValue("CONSIGNES");
    vi.spyOn(api, "aiAgentStep").mockImplementation((req) => new Promise((answer, fail) => steps.push({ req, answer, fail })));
    vi.spyOn(api, "aiChat").mockResolvedValue("Réponse simple");
    useStore.setState({ projects: { [ROOT]: { ...emptyProject(ROOT), main: "main.typ", active: "main.typ", tabs: ["main.typ"], tree: await api.listTree(ROOT) } }, toasts: [], online: true, modal: null });
    prefs({});
  });
  afterEach(() => { setLocked(ROOT, false); useStore.setState({ projects: initial.projects, settings: initial.settings, toasts: [], modal: null, panel: initial.panel }); vi.restoreAllMocks(); });

  it("réponse par étapes coupée par le service : c'est dit", async () => {
    askAi(ROOT, "Que dit l'intro ?");
    (await step(1)).answer({ ...say("Elle dit bon"), cut: true });
    await answered();
    expect(last()).toMatchObject({ cut: true, content: "Elle dit bon" });
  });

  describe("modèle qui ne répond plus", () => {
    const slow = () => new Error(`${TOO_SLOW} : il est sans doute surchargé.`);
    it("l'autre modèle reprend à la même étape, et termine la question", async () => {
      prefs({ aiProvider: "gemini" });
      askAi(ROOT, "Que dit l'intro ?");
      (await step(1)).answer(use("read_file", { path: "main.typ" }));
      const two = await step(2);
      const first = two.req.model;
      two.fail(slow());
      const three = await step(3);
      expect(three.req.model).toBe(siblingModel(presetById("gemini"), first));
      expect(three.req.messages).toEqual(two.req.messages); // nothing is redone
      three.answer(use("read_file", { path: "main.typ" }, "c2"));
      const four = await step(4);
      expect(four.req.model).toBe(three.req.model);
      four.answer(say("Elle dit bonjour."));
      await answered();
      expect(last()).toMatchObject({ content: "Elle dit bonjour.", model: three.req.model });
      expect(last().steps).toContain(`${first} ne répondait pas : l'autre modèle prend le relais`);
    });

    it("les deux sont muets : erreur claire, sans tourner en rond ; un modèle sans « jumeau » : erreur aussitôt", async () => {
      prefs({ aiProvider: "gemini" });
      askAi(ROOT, "Que dit l'intro ?");
      (await step(1)).fail(slow()); (await step(2)).fail(slow());
      await answered();
      expect([steps.length, last().error]).toEqual([2, true]);
      prefs({ aiProvider: "nvidia" });
      askAi(ROOT, "Que dit l'intro ?");
      (await step(3)).fail(slow());
      await until(() => chat().msgs.length === 4, "deuxième erreur");
      expect(steps).toHaveLength(3);
    });

    it("bouton proposé seulement après un long silence ; « Arrêter » reste un arrêt", async () => {
      const html = (ms: number, other: string | null) => renderToStaticMarkup(createElement(LiveStatusForTest, { l: { flow: newFlow(), calls: new Map(), count: 0, other, since: Date.now() - ms, steps: [], stepMs: [], thinkMs: 0, thinkingSince: Date.now() - ms } }));
      expect([html(5_000, "b"), html(60_000, null), html(60_000, "b")].map((h) => h.includes("data-swap"))).toEqual([false, false, true]);
      vi.spyOn(api, "aiStop").mockResolvedValue(true);
      prefs({ aiProvider: "gemini" });
      askAi(ROOT, "Que dit l'intro ?");
      const one = await step(1);
      stopAi(ROOT, chat().id);
      one.fail(new Error("Réponse arrêtée."));
      await new Promise((r) => setTimeout(r, 60));
      expect(steps).toHaveLength(1);
      // Requested by the user: the other model starts at once, without cutting the first; the first to answer is kept.
      askAi(ROOT, "Que dit l'intro ?");
      const two = await step(2);
      swapForTest(chat().id);
      const three = await step(3);
      expect(three.req.model).not.toBe(two.req.model);
      expect(three.req.requestId).not.toBe(two.req.requestId);
      three.answer(say("Réponse du second."));
      await until(() => last().content === "Réponse du second.", "réponse du second");
      expect(api.aiStop).toHaveBeenLastCalledWith(two.req.requestId);
      two.answer(say("Trop tard."));
      await new Promise((r) => setTimeout(r, 30));
      expect(last()).toMatchObject({ content: "Réponse du second.", model: three.req.model });
    });

    it("modèle lent : l'autre part tout seul ; le premier qui écrit est gardé et affiché ; « Arrêter » coupe les deux", async () => {
      const stop = vi.spyOn(api, "aiStop").mockResolvedValue(true);
      RELAY.after = RELAY.soon = 20;
      // Model chosen by hand at NVIDIA: the service's recommended model helps it.
      prefs({ aiProvider: "nvidia", aiModels: { nvidia: "minimaxai/minimax-m3.1-flash" } });
      askAi(ROOT, "Que dit l'intro ?");
      const one = await step(1), two = await step(2);
      expect([one.req.model, two.req.model]).toEqual(["minimaxai/minimax-m3.1-flash", presetById("nvidia").model]);
      heard({ id: one.req.requestId, kind: "text", text: "Je commence" }); // the slow one wakes up first
      expect(stop).toHaveBeenCalledWith(two.req.requestId);
      heard({ id: two.req.requestId, kind: "text", text: "PERDU" });
      one.answer(say("Je commence et je finis."));
      await answered();
      expect(last()).toMatchObject({ content: "Je commence et je finis.", model: one.req.model });

      askAi(ROOT, "Et la suite ?");
      const three = await step(3), four = await step(4);
      stop.mockClear();
      stopAi(ROOT, chat().id);
      expect(stop.mock.calls.map((c) => c[0]).sort()).toEqual([three.req.requestId, four.req.requestId].sort());
      three.fail(new Error("Réponse arrêtée.")); four.fail(new Error("Réponse arrêtée."));
      await new Promise((r) => setTimeout(r, 50));
      expect(steps).toHaveLength(4);

      // Paid service: never two requests without the user wanting it.
      prefs({ aiProvider: "claude" });
      askAi(ROOT, "Que dit l'intro ?");
      (await step(5));
      await new Promise((r) => setTimeout(r, 60));
      expect(steps).toHaveLength(5);
    });

    it("tous surchargés : redemandé après une courte pause, puis erreur", async () => {
      RELAY.pauses = [10];
      prefs({ aiProvider: "gemini" });
      askAi(ROOT, "Que dit l'intro ?");
      const busy = () => new Error("Surchargé.\n--\nHTTP 503 : busy");
      for (const n of [1, 2, 3, 4]) (await step(n)).fail(busy());
      await answered();
      expect([steps.length, last().error]).toEqual([4, true]);
      askAi(ROOT, "Que dit l'intro ?");
      (await step(5)).fail(busy()); (await step(6)).fail(busy());
      (await step(7)).answer(say("Enfin."));
      await until(() => last().content === "Enfin.", "réponse");
    });

    it("PDF joint à une question d'avant : redonné à l'IA dans la suite, sauf pour une simple correction de texte", async () => {
      const left = vi.spyOn(api, "aiFilesLeft").mockImplementation(async (f) => f.filter((x) => !x.includes("supprimé")));
      const d = newChat(loadChats(ROOT));
      const old: AiMsg[] = [{ role: "user", content: "Regarde", files: ["C:/Docs/annoté.pdf", "C:/Docs/supprimé.pdf"] }, { role: "assistant", content: "Vu." }];
      saveChats(ROOT, old.reduce((x, m) => addMsg(x, d.current!, m), d));
      askAi(ROOT, "Ajoute les remarques du professeur");
      const one = await step(1);
      const q = one.req.messages.at(-1)!;
      expect(q.files).toEqual(["C:/Docs/annoté.pdf"]);
      expect(q.content).toContain("redonnée(s) ici : annoté.pdf");
      one.answer(use("read_file", { path: "annoté.pdf" }));
      const two = await step(2);
      expect(two.req.messages.some((m) => m.files?.length)).toBe(true); // at each step
      expect(two.req.messages.at(-1)!.content).toContain("ne la cherche pas");
      two.answer(say("J'ai besoin d'une précision ?"));
      await until(() => chat().msgs.length === 4, "réponse");
      expect(last().steps![0]).toBe("Relit « annoté.pdf »");
      left.mockClear();
      askAi(ROOT, "corrige l'orthographe");
      await until(() => chat().msgs.length === 6, "réponse courte");
      expect(left).not.toHaveBeenCalled();
      expect(earlierFiles([{ role: "user", content: "", files: ["1", "2", "3", "4"] }], ["4", "5"])).toEqual(["1", "2", "3"]);
    });

    it("changer d'IA en route : la nouvelle reçoit toute la discussion, aussi pour une petite correction ; « ＋ » repart de zéro", async () => {
      const said = (c: AiMsg[]) => c.reduce((d, m) => addMsg(d, d.current!, m), newChat(loadChats(ROOT)));
      saveChats(ROOT, said(Array.from({ length: 24 }, (_, i): AiMsg => ({ role: i % 2 ? "assistant" : "user", content: i ? `message ${i}` : "Je veux un ton formel" }))));
      prefs({ aiProvider: "gemini" });
      askAi(ROOT, "Que penses-tu du plan ?");
      (await step(1)).answer(say("Bien."));
      await until(() => chat().msgs.length === 26, "réponse");
      prefs({ aiProvider: "nvidia" });
      askAi(ROOT, "Et l'intro ?");
      const two = await step(2);
      expect(two.req.provider).toBe("nvidia");
      expect(two.req.messages.map((m) => m.content)).toEqual(expect.arrayContaining(["Je veux un ton formel", "Que penses-tu du plan ?", "Bien."]));
      two.answer(say("Bien aussi."));
      await until(() => chat().msgs.length === 28, "réponse");
      askAi(ROOT, "corrige l'orthographe");
      await until(() => chat().msgs.length === 30, "réponse courte");
      expect(vi.mocked(api.aiChat).mock.calls.at(-1)![0].messages[0]!.content).toBe("Je veux un ton formel");
      saveChats(ROOT, newChat(loadChats(ROOT)));
      askAi(ROOT, "Que dit l'intro ?");
      expect((await step(3)).req.messages).toHaveLength(1);
    });

    it("demande d'accès dans le panneau : l'IA attend le clic ; « Arrêter » vaut un refus", async () => {
      const log = vi.spyOn(api, "gitLog").mockResolvedValue([]);
      askAi(ROOT, "Pourquoi ce passage a changé ?");
      (await step(1)).answer(use("list_versions", {}));
      await until(() => !!accessForTest(chat().id), "demande");
      expect([steps.length, log.mock.calls.length]).toEqual([1, 0]);
      const html = renderToStaticMarkup(createElement(LiveStatusForTest, { l: { flow: newFlow(), calls: new Map(), count: 0, since: 0, steps: [], stepMs: [], thinkMs: 0, thinkingSince: null, access: accessForTest(chat().id)! } }));
      expect(html).toContain("lire les anciennes versions (Git) de ce projet");
      expect(html).toContain("data-allow");
      accessForTest(chat().id)!.answer(true);
      const two = await step(2);
      expect(log).toHaveBeenCalledWith(ROOT, 40, undefined);
      two.answer(say("Rien trouvé."));
      await answered();

      askAi(ROOT, "Encore ?");
      (await step(3)).answer(use("list_versions", {}));
      await until(() => !!accessForTest(chat().id), "demande");
      log.mockClear();
      stopAi(ROOT, chat().id);
      await new Promise((r) => setTimeout(r, 50));
      expect([steps.length, log.mock.calls.length]).toEqual([3, 0]);

      askAi(ROOT, "Compare avec l'ancienne version"); // they mention it: no question
      (await step(4)).answer(use("list_versions", {}));
      (await step(5)).answer(say("ok"));
      expect(log).toHaveBeenCalledTimes(1);
    });

    it("plusieurs petits fichiers choisis : donnés d'un coup, sans étape pour les lire", async () => {
      prefs({ aiScope: "picked", aiPicked: { [ROOT]: ["main.typ", "intro.typ", "annexe.typ", "a.typ", "b.typ"] } });
      for (const f of ["a.typ", "b.typ"]) await api.writeText(ROOT, f, "= Petit\n");
      const tree = await api.listTree(ROOT);
      useStore.setState((s) => ({ projects: { [ROOT]: { ...s.projects[ROOT]!, tree } } }));
      askAi(ROOT, "Que dit l'intro ?");
      (await step(1)).answer(say("ok"));
      await answered();
      expect(vi.mocked(api.aiAgentSystem).mock.calls[0]![0].mentioned).toHaveLength(5);
    });

    it("mêmes mots que le moteur, et phrases traduites", () => {
      expect(readFileSync("crates/typhive-core/src/ai.rs", "utf8")).toContain(`TOO_SLOW: &str = "${TOO_SLOW}`);
      for (const k of ["{model} ne répondait pas : l'autre modèle prend le relais", "Essayer l'autre modèle", "Continuer cette question avec {model}", "Service surchargé : nouvel essai", "Réponse lente : un autre modèle essaie aussi."]) for (const d of [EN, DE]) expect(d[k], k).toBeTruthy();
    });
  });

  it("l'IA prétend avoir modifié, même relancée : c'est dit clairement", async () => {
    askAi(ROOT, "Ajoute un paragraphe dans l'intro");
    (await step(1)).answer(say("J'ai ajouté le paragraphe. Tout compile."));
    const two = await step(2);
    expect(two.req.deep).toBe(false);
    two.answer(say("Le paragraphe est ajouté."));
    const three = await step(3);
    expect(three.req.deep).toBe(true);
    three.answer(say("Le paragraphe est ajouté."));
    await answered();
    expect(last()).toMatchObject({ nothing: true });
    expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: last(), root: ROOT, chatId: "c", index: 1 }))).toContain("data-nothing");
  });

  it("demande vague : l'IA pose une question à boutons ; la réponse lance le travail, sans autre question", async () => {
    const q = "fait moi une mise en page propore pour mon texte svp je veux nu truc aéré svp";
    askAi(ROOT, q);
    const one = await step(1);
    expect(one.req.messages.at(-1)!.content).toContain("commence par ask_user");
    expect(one.req.tools.map((x) => x.name)).toContain("ask_user");
    one.answer(use("ask_user", { question: "Quel style voulez-vous ?", choices: ["Grandes marges", "Corrige aussi le titre"] }));
    await answered();
    expect(steps).toHaveLength(1);
    expect(last()).toMatchObject({ content: "Quel style voulez-vous ?", choices: ["Grandes marges", "Corrige aussi le titre"] });
    expect(last().nothing).toBeUndefined();
    const html = (onAsk?: () => void) => renderToStaticMarkup(createElement(AiBubbleForTest, { m: last(), root: ROOT, chatId: chat().id, index: 1, onAsk }));
    expect(html(() => {})).toMatch(/data-choices[^]*Grandes marges[^]*Corrige aussi le titre/);
    expect(html()).not.toContain("data-choices"); // already answered: no more buttons
    // "Corrige…" would usually be a short request: here it is an answer, the AI keeps its tools and the original request.
    askAi(ROOT, "Corrige aussi le titre");
    const two = await step(2);
    expect(api.aiChat).not.toHaveBeenCalled();
    expect(two.req.tools.map((x) => x.name)).not.toContain("ask_user");
    expect(two.req.messages.map((m) => m.content)).toEqual([q, "Quel style voulez-vous ?\n[Réponses proposées : 1. Grandes marges ; 2. Corrige aussi le titre]", "Corrige aussi le titre"]);
    two.answer(use("propose_changes", { ...change("main.typ", "= Labo", "#set page(margin: 3cm)\n= Labo"), message: "Marges plus larges." }));
    await until(() => chat().msgs.length === 4, "travail");
    expect(parseEdits(last().content).edits).toHaveLength(1);
    // The next question may ask one again; a clear request is not pushed to do so.
    askAi(ROOT, "Ajoute un tableau des mesures");
    const three = await step(3);
    expect(three.req.tools.map((x) => x.name)).toContain("ask_user");
    expect(three.req.messages.at(-1)!.content).toBe("Ajoute un tableau des mesures");
  });

  it("lit, propose, répond : la modification attend « Accepter », rien n'est écrit", async () => {
    askAi(ROOT, "Change le bonjour de l'intro");
    (await step(1)).answer(use("read_file", { path: "intro.typ" }));
    const two = await step(2);
    expect(two.req).toMatchObject({ system: "CONSIGNES", requestId: expect.stringContaining(steps[0]!.req.requestId) });
    expect(two.req.messages.at(-1)!.content).toContain("Bonjour.");
    two.answer(use("propose_changes", change("intro.typ", "Bonjour.", "Bonsoir.")));
    (await step(3)).answer(say("J'ai rendu l'accueil plus formel."));
    await answered();
    expect(parseEdits(last().content)).toEqual({ text: "J'ai rendu l'accueil plus formel.", edits: [{ file: "intro.typ", search: "Bonjour.", replace: "Bonsoir.", why: "parce que" }] });
    expect(last()).toMatchObject({ tokens: 30, steps: ["Lit « intro.typ »", "Prépare ses modifications et les essaie"] });
    expect(disk.writes).toEqual([]);
    expect(disk.files.get("intro.typ")).toContain("Bonjour.");
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: last(), root: ROOT, chatId: chat().id, index: 1 }));
    expect(html).toContain("2 étapes");
    expect(html).toContain("Accepter");
    expect(html).toContain("Bonsoir.");
  });

  it("proposition qui compile avec sa réponse : une étape de moins, et les temps sont notés", async () => {
    askAi(ROOT, "Change le texte");
    (await step(1)).answer(use("propose_changes", { ...change("main.typ", "Texte un.", "Texte deux."), message: "J'ai changé le texte." }));
    await answered();
    expect(steps).toHaveLength(1);
    expect(parseEdits(last().content)).toMatchObject({ text: "J'ai changé le texte.", edits: [{ replace: "Texte deux." }] });
    const m = last();
    expect(m.ms).toBeGreaterThanOrEqual(m.thinkMs!);
    expect(m.stepMs).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: { ...m, ms: 12400, thinkMs: 11000, stepMs: [11000] }, root: ROOT, chatId: chat().id, index: 1 }))).toMatch(/réponse en 12 s[^]*|· 11 s/);
  });

  it("corriger un texte : UN appel, avec le fichier ouvert seulement, le modèle choisi et une réflexion réduite", async () => {
    prefs({ aiModels: { gemini: "gemini-flash-lite-latest" } });
    vi.mocked(api.aiChat).mockResolvedValue("Une faute corrigée.\nPourquoi : accord.\n<<<<<<< main.typ\nTexte un.\n=======\nTextes uns.\n>>>>>>>");
    askAi(ROOT, "relis ce texte et corrige la syntaxe");
    await answered();
    expect([steps.length, vi.mocked(api.aiChat).mock.calls.length]).toEqual([0, 1]);
    expect(vi.mocked(api.aiChat).mock.calls[0]![0]).toMatchObject({ quick: true, scope: "file", whole: true, active: "main.typ", model: "gemini-flash-lite-latest" });
    expect(last()).toMatchObject({ model: "gemini-flash-lite-latest", ms: expect.any(Number) });
    expect(parseEdits(last().content).edits).toHaveLength(1);
    expect(disk.writes).toEqual([]);
  });

  it("« traduis le rapport » : tout le projet (avec les outils), pas seulement le fichier ouvert", async () => {
    askAi(ROOT, "traduis le rapport en anglais");
    (await step(1)).answer(say("Rien à corriger."));
    await answered();
    expect(api.aiChat).not.toHaveBeenCalled();
    // The AI set to the open file: that one only, in one answer.
    vi.mocked(api.aiChat).mockResolvedValue("Rien à traduire.");
    prefs({ aiScope: "file" });
    askAi(ROOT, "traduis le rapport en anglais");
    await until(() => last().content === "Rien à traduire.", "réponse courte");
    expect(steps).toHaveLength(1);
  });

  describe("demande courte : jamais de fausse modification", () => {
    const blk = (a: string, b: string, why = "accord.") => `Voilà.\n\nPourquoi : ${why}\n<<<<<<< main.typ\n${a}\n=======\n${b}\n>>>>>>>`;
    const PHRASE = "Les valeurs se trouvent dans le tableau.";
    beforeEach(async () => {
      const text = `= Labo\n\nDébut du texte. ${PHRASE}\n`;
      await api.writeText(ROOT, "main.typ", text); // same text in the folder: a different tab would be read again
      useStore.setState((s) => ({ projects: { [ROOT]: { ...s.projects[ROOT]!, buffers: { "main.typ": text }, saved: { "main.typ": text } } } }));
    });
    const calls = () => vi.mocked(api.aiChat).mock.calls.map((c) => c[0]);

    it("faute inventée : écartée avec une explication, sans erreur rouge ni nouvel appel", async () => {
      vi.mocked(api.aiChat).mockResolvedValue(blk(PHRASE.replace("trouvent", "trouve"), PHRASE, "« se trouve » devient « se trouvent »."));
      askAi(ROOT, "corrige la syntaxe");
      await answered();
      expect(calls()).toHaveLength(1);
      expect(parseEdits(last().content).edits).toEqual([]);
      expect(last().useless).toBe(1);
      const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: last(), root: ROOT, chatId: chat().id, index: 1 }));
      expect(html).toContain("Rien à changer : votre fichier contient déjà ce texte.");
      expect(html).not.toContain("Passage introuvable");
    });

    it("textes à l'envers : avec sa raison, remis dans le bon sens ; sans raison claire, on lui redemande", async () => {
      const better = "Les valeurs figurent dans le tableau.";
      vi.mocked(api.aiChat).mockResolvedValueOnce(blk(better, PHRASE, "« se trouvent » devient « figurent »."));
      askAi(ROOT, "corrige la syntaxe");
      await answered();
      expect(calls()).toHaveLength(1);
      expect(parseEdits(last().content).edits).toMatchObject([{ search: PHRASE, replace: better }]);
      expect(renderToStaticMarkup(createElement(AiBubbleForTest, { m: last(), root: ROOT, chatId: chat().id, index: 1 }))).toContain("remis dans le bon sens");

      vi.mocked(api.aiChat).mockResolvedValueOnce(blk(better, PHRASE)).mockResolvedValueOnce(blk(PHRASE, better));
      askAi(ROOT, "corrige la syntaxe");
      await until(() => chat().msgs.length === 4, "deuxième réponse");
      expect(calls()).toHaveLength(3);
      expect(calls()[2]!.messages.at(-1)!.content).toContain("à l'envers");
      expect(parseEdits(last().content).edits).toMatchObject([{ search: PHRASE, replace: better }]);
      expect(last().useless).toBeUndefined();

      // The AI insists: there is really nothing to change.
      vi.mocked(api.aiChat).mockResolvedValue(blk(better, PHRASE));
      askAi(ROOT, "corrige la syntaxe");
      await until(() => chat().msgs.length === 6, "troisième réponse");
      expect(last()).toMatchObject({ useless: 1 });
      expect(parseEdits(last().content).edits).toEqual([]);
      expect(last()).not.toHaveProperty("unsure");
    });

    it("passage introuvable : l'IA le refait une fois, et seule la bonne version est montrée", async () => {
      vi.mocked(api.aiChat).mockResolvedValueOnce(blk("Phrase complètement inventée par le modèle.", "Autre chose de nouveau.")).mockResolvedValueOnce(blk("Début du texte.", "Introduction du texte."));
      askAi(ROOT, "corrige la syntaxe");
      await answered();
      expect(calls()).toHaveLength(2);
      expect(calls()[1]!.quick).toBe(true);
      expect(calls()[1]!.messages.at(-1)!.content).toContain("Phrase complètement inventée");
      expect(parseEdits(last().content).edits).toMatchObject([{ search: "Début du texte.", replace: "Introduction du texte.", why: "accord." }]);
      expect(last().steps).toEqual(["Un passage était mal recopié : l'IA le refait"]);
    });

    it("modèle surchargé ou quota épuisé : l'autre modèle du service répond ; clé refusée : non", async () => {
      vi.mocked(api.aiChat).mockRejectedValueOnce(new Error("Surchargé.\n--\nHTTP 503 : busy")).mockResolvedValueOnce(blk("Début du texte.", "Introduction du texte."));
      askAi(ROOT, "corrige la syntaxe");
      await answered();
      expect(calls().map((c) => c.model)).toEqual(["gemini-flash-latest", "gemini-flash-lite-latest"]);
      expect(last().model).toBe("gemini-flash-lite-latest");
      expect([otherModel(presetById("gemini"), "gemini-flash-lite-latest", "x\n--\nHTTP 429 : q"), otherModel(presetById("gemini"), "gemini-flash-latest", "x\n--\nHTTP 401 : q"), otherModel(presetById("nvidia"), "z-ai/glm-5.3-flash", "x\n--\nHTTP 429 : q")]).toEqual(["gemini-flash-latest", null, presetById("nvidia").model]);
    });
  });

  it("« essai » : un appel, sans rien envoyer du projet", async () => {
    vi.mocked(api.aiChat).mockResolvedValue("Je suis là.");
    askAi(ROOT, "essai");
    await answered();
    expect([steps.length, vi.mocked(api.aiChat).mock.calls.length]).toEqual([0, 1]);
    expect(vi.mocked(api.aiChat).mock.calls[0]![0]).toMatchObject({ quick: true, scope: "none", rootPath: null, mentioned: [] });
    expect(last().content).toBe("Je suis là.");
  });

  it("service muet : prévenu après 30 secondes, pas avant", () => {
    const html = (ms: number) => renderToStaticMarkup(createElement(LiveStatusForTest, { l: { flow: newFlow(), calls: new Map(), count: 0, since: Date.now() - ms, steps: [], stepMs: [], thinkMs: 0, thinkingSince: Date.now() - ms } }));
    expect(html(12_000)).not.toContain("data-silent");
    expect(html(98_000)).toMatch(/1 min 38 s[^]*data-silent/);
  });

  describe("une proposition doit compiler", () => {
    const reply = (neu: string) => `Voilà.\n\nPourquoi : mieux.\n<<<<<<< main.typ\nTexte un.\n=======\n${neu}\n>>>>>>>`;
    beforeEach(() => {
      vi.mocked(api.checkCompile).mockImplementation(async (r) => (Object.values(r.overlay).some((s) => s.includes("#casse")) ? err("unknown variable: casse") : ok));
    });
    const calls = () => vi.mocked(api.aiChat).mock.calls.map((c) => c[0]);

    it("mode rapide : refaite une fois avec l'erreur sous les yeux ; corrigée, elle seule est montrée", async () => {
      vi.mocked(api.aiChat).mockResolvedValueOnce(reply("#casse")).mockResolvedValueOnce(reply("Texte deux."));
      askAi(ROOT, "corrige la syntaxe de ce texte");
      await answered();
      expect(calls()).toHaveLength(2);
      expect(calls()[1]!.quick).toBeFalsy();
      expect(calls()[1]!.debug).toBe(true); // error guide attached
      expect(calls()[1]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
      expect(calls()[1]!.messages.at(-1)!.content).toContain("main.typ:2 : unknown variable: casse");
      expect(parseEdits(last().content).edits.map((e) => e.replace)).toEqual(["Texte deux."]);
      expect(last()).toMatchObject({ checks: [null], steps: ["Une modification ne compilait pas : l'IA la corrige"] });
      expect(last().dropped).toBeUndefined();
    });

    it("mode rapide : toujours fausse après une relance, elle n'est pas montrée, et on dit pourquoi", async () => {
      vi.mocked(api.aiChat).mockResolvedValue(reply("#casse"));
      askAi(ROOT, "corrige la syntaxe de ce texte");
      await answered();
      expect(calls()).toHaveLength(2);
      expect(parseEdits(last().content)).toEqual({ text: "Voilà.", edits: [] });
      expect(last().dropped).toEqual([{ file: "main.typ", err: "main.typ:2 : unknown variable: casse" }]);
      const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: last(), root: ROOT, chatId: chat().id, index: 1, onAsk: () => {} }));
      expect(html).toContain("1 modification écartée, car elle cassait le document.");
      // The technical error is in "Details", not in the warning.
      expect(html.slice(html.indexOf("data-details"))).toContain("unknown variable: casse");
      expect(html.slice(0, html.indexOf("data-details"))).not.toContain("unknown variable");
      expect(html).not.toContain("Accepter");
    });

    it("mode lent sans outils : jusqu'à trois relances", async () => {
      prefs({ aiAgent: false });
      vi.mocked(api.aiChat).mockResolvedValue(reply("#casse"));
      askAi(ROOT, "Ajoute un tableau");
      await answered();
      expect(calls()).toHaveLength(4);
      expect(last().dropped).toHaveLength(1);
    });

    it("mode lent avec outils : les corrections faites pendant les étapes comptent, trois en tout", async () => {
      vi.mocked(api.aiChat).mockResolvedValue(reply("#casse"));
      askAi(ROOT, "Ajoute un tableau");
      for (let i = 1; i <= 2; i++) (await step(i)).answer(use("propose_changes", change("main.typ", "Texte un.", "#casse")));
      (await step(3)).answer(say("Voilà ma proposition."));
      await answered();
      expect(calls()).toHaveLength(2); // 1 correction by steps + 2
      expect(parseEdits(last().content).edits).toEqual([]);
      expect(last().dropped).toHaveLength(1);
    });

    it("« Arrêter » pendant la correction : rien n'arrive ensuite", async () => {
      let answer: ((s: string) => void) | null = null;
      vi.mocked(api.aiChat).mockResolvedValueOnce(reply("#casse")).mockImplementationOnce(() => new Promise((r) => { answer = r; }));
      askAi(ROOT, "corrige la syntaxe");
      await until(() => !!answer, "relance partie");
      stopAi(ROOT, chat().id);
      answer!(reply("Texte deux."));
      await new Promise((r) => setTimeout(r, 30));
      expect(chat().msgs.map((m) => m.content)).toEqual(["corrige la syntaxe", "Réponse arrêtée."]);
    });

    it("un fichier interdit n'est jamais joint à la relance", async () => {
      prefs({ aiAgent: false, aiScope: "tabs" });
      vi.mocked(api.aiChat).mockResolvedValue(reply("#casse") + "\nPourquoi : aussi.\n<<<<<<< intro.typ\nBonjour.\n=======\nBonsoir.\n>>>>>>>");
      askAi(ROOT, "Ajoute un tableau");
      await answered();
      for (const c of calls()) expect(c).toMatchObject({ onlyListed: true, mentioned: calls()[0]!.mentioned });
      // The good change stays, the bad one is removed.
      expect(parseEdits(last().content).edits.map((e) => e.file)).toEqual(["intro.typ"]);
      expect(last().checks).toEqual([null]);
    });
  });

  it("le texte à corriger est dans un autre fichier : l'IA le dit, et on reprend avec les outils", async () => {
    vi.mocked(api.aiChat).mockResolvedValue("OUTILS");
    askAi(ROOT, "corrige les fautes de la partie annexe");
    (await step(1)).answer(say("Rien à corriger."));
    await answered();
    expect(last().content).toBe("Rien à corriger.");
  });

  it("« Arrêter » pendant une correction rapide : rien n'arrive ensuite", async () => {
    let answer!: (s: string) => void;
    vi.mocked(api.aiChat).mockImplementation(() => new Promise((r) => { answer = r; }));
    askAi(ROOT, "corrige les fautes");
    await until(() => !!answer, "question partie");
    stopAi(ROOT, chat().id);
    answer("OUTILS");
    await new Promise((r) => setTimeout(r, 30));
    expect([chat().msgs.length, steps.length]).toEqual([2, 0]);
  });

  it("petit projet : donné en entier d'office, le fichier cité d'abord ; grand projet : seulement ce qui parle de la demande", async () => {
    askAi(ROOT, "Que dit annexe.typ ?");
    (await step(1)).answer(say("Rien."));
    await answered();
    const sent = () => vi.mocked(api.aiAgentSystem).mock.calls.at(-1)![0];
    expect(sent()).toMatchObject({ mentioned: ["annexe.typ", "main.typ", "intro.typ"], readable: ["annexe.typ", "intro.typ", "main.typ"], messages: [] });

    await api.writeText(ROOT, "moteur.typ", `= Moteur\nLe rendement baisse.\n${"Phrase du moteur. ".repeat(700)}`);
    await api.writeText(ROOT, "histoire.typ", "Phrase sans rapport. ".repeat(1200));
    const tree = await api.listTree(ROOT);
    useStore.setState((s) => ({ projects: { [ROOT]: { ...s.projects[ROOT]!, tree } } }));
    askAi(ROOT, "Pourquoi le rendement baisse ?");
    (await step(2)).answer(say("Parce que."));
    expect(sent().mentioned).toEqual(expect.arrayContaining(["main.typ", "moteur.typ"]));
    expect(sent().mentioned).not.toContain("histoire.typ");
    expect(sent().readable).toContain("histoire.typ"); // the AI can still read it

    // An AI on the computer has little memory: nothing guessed.
    await until(() => chat().msgs.length === 4, "réponse");
    prefs({ aiProvider: "ollama" });
    askAi(ROOT, "Pourquoi le rendement baisse ?");
    await step(3);
    expect(sent().mentioned).toEqual(["main.typ"]);
  });

  it("fichiers cochés : les autres restent interdits ; aucun fichier : ancienne méthode", async () => {
    prefs({ aiScope: "picked", aiPicked: { [ROOT]: ["intro.typ"] } });
    askAi(ROOT, "Résume");
    const one = await step(1);
    expect(vi.mocked(api.aiAgentSystem).mock.calls[0]![0]).toMatchObject({ mentioned: ["intro.typ"], readable: ["intro.typ"] });
    one.answer(use("read_file", { path: "main.typ" }));
    await until(() => !!accessForTest(chat().id), "demande d'accès");
    accessForTest(chat().id)!.answer(false);
    expect((await step(2)).req.messages.at(-1)!.content).toContain("n'a pas permis de lire « main.typ »");
    stopAi(ROOT, chat().id);
    prefs({ aiScope: "none" });
    askAi(ROOT, "Bonjour");
    await answered();
    await until(() => last().content === "Réponse simple", "réponse simple");
    expect(steps).toHaveLength(2);
  });

  it("réglage décoché, ou modèle sans outils : une seule question, comme avant (et c'est retenu)", async () => {
    prefs({ aiAgent: false });
    askAi(ROOT, "Un");
    await answered();
    expect([last().content, steps.length]).toEqual(["Réponse simple", 0]);
    prefs({});
    askAi(ROOT, "Deux");
    (await step(1)).fail(new Error("Pas compris\n--\nHTTP 400 : model does not support tools"));
    await answered();
    expect(last().content).toBe("Réponse simple");
    askAi(ROOT, "Trois");
    await answered();
    expect(steps).toHaveLength(1);
  });

  it("« Arrêter » : plus aucun appel, même si l'étape répond en retard", async () => {
    askAi(ROOT, "Lis tout");
    const one = await step(1);
    stopAi(ROOT, chat().id);
    expect(last().stopped).toBe(true);
    one.answer(use("read_file", { path: "intro.typ" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(steps).toHaveLength(1);
    expect(chat().msgs).toHaveLength(2);
    expect(api.aiChat).not.toHaveBeenCalled();
  });

  it("panne après une proposition : elle n'est pas perdue ; panne avant : erreur claire", async () => {
    askAi(ROOT, "Change");
    (await step(1)).answer(use("propose_changes", change("main.typ", "Texte un.", "Texte deux.")));
    (await step(2)).fail(new Error("Limite atteinte pour ce service.\n--\nHTTP 429 : x"));
    await answered();
    expect(last().error).toBeUndefined();
    expect(parseEdits(last().content)).toMatchObject({ text: expect.stringContaining("Limite atteinte pour ce service."), edits: [{ replace: "Texte deux." }] });
    askAi(ROOT, "Encore");
    (await step(3)).fail(new Error("Limite atteinte pour ce service.\n--\nHTTP 429 : x"));
    (await step(4)).fail(new Error("Limite atteinte pour ce service.\n--\nHTTP 429 : x")); // the other model, same thing
    await answered();
    expect(last()).toMatchObject({ error: true, content: expect.stringContaining("429") });
  });

  it("modèle qui ne voit pas les images : on continue sans, une fois pour toutes", async () => {
    vi.spyOn(api, "pageImage").mockResolvedValue(["PNG", 1]);
    askAi(ROOT, "Regarde");
    (await step(1)).answer(use("view_page", { page: 1 }));
    const two = await step(2);
    expect(two.req.messages.at(-1)!.images).toEqual(["PNG"]);
    two.fail(new Error("x\n--\nHTTP 400 : model does not support image input"));
    const three = await step(3);
    expect(three.req.messages.at(-1)!.images).toBeUndefined();
    three.answer(use("view_page", { page: 1 }));
    expect((await step(4)).req.messages.some((m) => m.images)).toBe(false);
    steps[3]!.answer(say("Je n'ai pas pu regarder la page."));
    await answered();
    expect(last().content).toContain("pas pu regarder");
  });
});
