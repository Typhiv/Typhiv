// Path through the AI assistant with a fake engine: stop an answer, choose the files read, undo what was accepted,
// explain an error, ask something about a selected passage.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type AiRequest } from "../api";
import { explainQuestion } from "../actions/fixes";
import { ProblemsPanel } from "../components/Shell";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";
import { AiBubbleForTest, AiPanel, askAi, FilePicker, stopAi, storeChats, undoAccepted } from "../panels/AiPanel";
import { emptyProject, useStore, type Project } from "../store";
import { contextTokens, deleteChat, loadChats, newChat, pickedFiles, SELECTION_ACTIONS, SELECTION_MAX, scopeOf, selectionQuestion, toSend, withPicked, type AiMsg } from "./ai";
import { applyEdit, CUT_MARK, parseEdits, takeCut } from "./ai-edits";
import { clearReviews, decide, mayAccept, reviewKey, reviewsFor } from "./ai-review";
import { makeUndo, undoPlace, undoPlan } from "./ai-undo";
import { installFakeApi, type FakeDisk } from "./fake-api";

const ROOT = "C:/Projets/labo";
const initial = useStore.getState();
let disk: FakeDisk;
let asked: { req: AiRequest; answer: (s: string) => void; fail: (e: Error) => void }[];
const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const block = (f: string, a: string, b: string) => `Pourquoi : test.\n<<<<<<< ${f}\n${a}${a && "\n"}=======\n${b}${b && "\n"}>>>>>>>`;
const prefs = (p: Record<string, unknown>) => useStore.setState((s) => ({ settings: { ...s.settings, autosave: false, prefs: { aiEnabled: true, aiAgent: false, ...p } } }));
const chat = () => { const d = loadChats(ROOT); return d.chats.find((c) => c.id === d.current)!; };
const project = () => useStore.getState().projects[ROOT]!;
const text = (f: string) => project().buffers[f] ?? disk.files.get(f);

beforeEach(async () => {
  (globalThis as { window?: unknown }).window ??= new EventTarget();
  clearReviews();
  disk = installFakeApi({ "main.typ": "= Labo\n\nTexte un.\n\nTexte deux.\n", "intro.typ": "= Intro\n\nBonjour.\n", "annexe.typ": "= Annexe\n", "mesures.csv": "a,b\n" });
  asked = [];
  vi.spyOn(api, "aiChat").mockImplementation((req) => new Promise((ok, ko) => asked.push({ req, answer: ok, fail: ko })));
  useStore.setState({ projects: { [ROOT]: { ...emptyProject(ROOT), main: "main.typ", active: "main.typ", tabs: ["main.typ", "intro.typ"], tree: await api.listTree(ROOT) } }, toasts: [], online: true, modal: null });
  prefs({});
});
afterEach(() => { useStore.setState({ projects: initial.projects, settings: initial.settings, toasts: [], modal: null, panel: initial.panel }); vi.restoreAllMocks(); });

describe("bouton « Arrêter »", () => {
  it("coupe la réponse, ignore celle qui arriverait trop tard, et laisse poser une autre question tout de suite", async () => {
    expect(askAi(ROOT, "Écris un roman")).toBe(true);
    await wait();
    const first = asked[0]!;
    const stop = vi.spyOn(api, "aiStop").mockResolvedValue(true);
    stopAi(ROOT, chat().id);
    expect(stop).toHaveBeenCalledWith(first.req.requestId);
    expect(chat().msgs.at(-1)).toMatchObject({ stopped: true, error: true });
    // Another question leaves at once (not "the AI is already answering").
    expect(askAi(ROOT, "Plutôt un titre")).toBe(true);
    await wait();
    expect(asked).toHaveLength(2);
    expect(asked[1]!.req.requestId).not.toBe(first.req.requestId);
    // The AI knows that the first one was stopped.
    expect(asked[1]!.req.messages.map((m) => m.content)).toEqual([expect.stringContaining("Écris un roman\n[Demande arrêtée"), "Plutôt un titre"]);
    first.answer("ROMAN");                    // late answer to the stopped question: ignored
    first.fail(new Error("Réponse arrêtée."));
    await wait();
    expect(JSON.stringify(chat().msgs)).not.toContain("ROMAN");
    asked[1]!.answer("= Titre");
    await wait();
    expect(chat().msgs.map((m) => m.content)).toEqual(["Écris un roman", "Réponse arrêtée.", "Plutôt un titre", "= Titre"]);
    stopAi(ROOT, chat().id); // nothing left to stop: no effect
    expect(stop).toHaveBeenCalledTimes(1);
    expect(chat().msgs).toHaveLength(4);
  });

  it("une pièce jointe dont la question a été arrêtée n'a pas été lue : elle repart avec la question suivante", () => {
    const msgs: AiMsg[] = [
      { role: "user", content: "vieux", files: ["C:/a.pdf"] }, { role: "assistant", content: "Notes sur a.pdf" },
      { role: "user", content: "Résume", files: ["C:/b.pdf"] }, { role: "assistant", content: "Réponse arrêtée.", error: true, stopped: true },
      { role: "user", content: "En 3 lignes" },
    ];
    const sent = toSend(msgs);
    expect(sent.at(-1)).toEqual({ role: "user", content: "En 3 lignes", files: ["C:/b.pdf"] });
    expect(sent[0]!.content).toContain("à cette question : a.pdf");
    expect(sent[2]!.files).toBeUndefined();
    expect(sent[2]!.content).not.toContain("jointe");
  });

  it("la réponse arrêtée s'affiche sobrement, avec « Réessayer »", () => {
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: { role: "assistant", content: "Réponse arrêtée.", error: true, stopped: true }, root: ROOT, chatId: "c", index: 1, onRetry: () => {} }));
    expect(html).toContain("data-stopped");
    expect(html).toContain("Réessayer");
    expect(html).not.toContain("text-bad");
  });
});

describe("choisir les fichiers que l'IA lit", () => {
  const request = async (q = "Que penses-tu du plan ?") => { askAi(ROOT, q); await wait(); return asked.at(-1)!.req; };

  it("fichiers cochés : seulement ceux-là (pas le fichier ouvert), plus ceux cités dans la question", async () => {
    prefs({ aiScope: "picked", aiPicked: { [ROOT]: ["annexe.typ", "supprime.typ"], "C:/autre": ["main.typ"] } });
    const r = await request("Regarde aussi intro.typ");
    expect(r).toMatchObject({ scope: "file", onlyListed: true, mentioned: ["intro.typ", "annexe.typ"] });
  });

  it("onglets ouverts : les onglets seulement", async () => {
    prefs({ aiScope: "tabs" });
    expect(await request()).toMatchObject({ scope: "file", onlyListed: true, mentioned: ["main.typ", "intro.typ"] });
  });

  it("tout le projet, fichier ouvert, aucun : comme avant", async () => {
    expect(await request()).toMatchObject({ scope: "project", onlyListed: false, mentioned: [] });
    stopAi(ROOT, chat().id); prefs({ aiScope: "file" });
    expect(await request()).toMatchObject({ scope: "file", onlyListed: false, active: "main.typ" });
    stopAi(ROOT, chat().id); prefs({ aiScope: "none" });
    expect(await request("lis intro.typ")).toMatchObject({ scope: "none", rootPath: null, mentioned: [] });
    expect(scopeOf({ aiScope: "n'importe quoi" })).toBe("project");
  });

  it("le choix est gardé par projet, sans les images ni les fichiers disparus", () => {
    const p = { aiPicked: withPicked({ aiPicked: { X: ["a.typ"] } }, "Y", ["b.typ", "logo.png", "parti.typ"]) };
    expect(pickedFiles(p, "X", ["a.typ", "b.typ"])).toEqual(["a.typ"]);
    expect(pickedFiles(p, "Y", ["a.typ", "b.typ", "logo.png"])).toEqual(["b.typ"]);
    expect(pickedFiles({ aiPicked: "abîmé" }, "Y", ["b.typ"])).toEqual([]);
  });

  it("la taille envoyée est estimée avant l'envoi : cocher un seul fichier coûte bien moins que tout le projet", () => {
    const tree = [["main.typ", 35_000], ["intro.typ", 3_500], ["gros.csv", 90_000], ["logo.png", 900_000]].map(([path, size]) => ({ path: path as string, size: size as number, is_dir: false }));
    const x = { active: "main.typ", tabs: ["main.typ", "intro.typ"], picked: ["intro.typ"], cited: [] as string[] };
    expect(contextTokens("project", tree, x)).toBe(11_000);     // neither the image nor the large data
    expect(contextTokens("picked", tree, x)).toBe(1_000);
    expect(contextTokens("tabs", tree, x)).toBe(11_000);
    expect(contextTokens("file", tree, x)).toBe(10_000);
    expect(contextTokens("file", tree, { ...x, cited: ["intro.typ"] })).toBe(11_000);
    expect(contextTokens("none", tree, x)).toBe(0);
  });

  it("le panneau propose les cinq choix et la liste à cocher", () => {
    prefs({ aiScope: "picked", aiPicked: { [ROOT]: ["annexe.typ"] } });
    Object.assign(useStore.getInitialState(), { settings: useStore.getState().settings, projects: useStore.getState().projects });
    const html = renderToStaticMarkup(createElement(AiPanel, { project: project() as Project }));
    for (const s of ["tout le projet", "le fichier ouvert", "les onglets ouverts", "les fichiers que je coche", "aucun fichier"]) expect(html).toContain(s);
    expect(html).toContain("1 fichier coché : changer…");
    expect(html).toContain("data-tokens");
    expect(html).not.toContain("data-many"); // small files: nothing to report
    prefs({ aiScope: "file" });
    const p = project() as Project;
    const many = (size: number) => renderToStaticMarkup(createElement(AiPanel, { project: { ...p, tree: p.tree.map((x) => (x.path === p.active ? { ...x, size } : x)) } }));
    Object.assign(useStore.getInitialState(), { settings: useStore.getState().settings });
    expect(many(1000)).not.toContain("data-tokens");
    expect(many(100_000)).toContain("Beaucoup de texte à lire");
    const list = renderToStaticMarkup(createElement(FilePicker, { root: ROOT, project: project(), picked: ["annexe.typ"], onClose: () => {} }));
    expect(list.match(/type="checkbox"/g)).toHaveLength(4);
    expect(list.match(/checked=""/g)).toHaveLength(1);
  });
});

describe("annuler une modification acceptée", () => {
  it("retrouve l'endroit même si le texte a changé autour, et refuse de deviner", () => {
    const before = "= A\n\nUn mot.\n\nUn autre.\n\nFin.\n";
    const e = { file: "a.typ", search: "Un mot.", replace: "Deux mots." };
    const u = makeUndo(before, e)!;
    const done = applyEdit(before, e);
    const after = done.ok ? done.text : "";
    const back = (t: string) => { const p = undoPlace(t, u); return p && t.slice(0, p.from) + p.insert + t.slice(p.to); };
    expect(back(after)).toBe(before);
    expect(back("// nouveau\n" + after.replace("Fin.", "Fin !"))).toBe("// nouveau\n" + before.replace("Fin.", "Fin !"));
    expect(back(after.replace("Deux mots.", "Trois mots."))).toBeNull();     // edited since
    expect(back("Deux mots. Deux mots.")).toBeNull();                        // two possible places
    expect(back(before)).toBeNull();                                         // already restored (Ctrl+Z)
  });

  it("la même phrase écrite ailleurs par l'utilisateur n'est jamais touchée ; un seul côté reconnu suffit", () => {
    const before = "= Début du rapport\n\nUn mot.\n\nLa suite du rapport est ici.\n";
    const u = makeUndo(before, { file: "a.typ", search: "Un mot.", replace: "Deux mots." })!;
    expect(undoPlace("= Autre texte\n\nrien à voir\n\nDeux mots.\n\nToujours rien.\n", u)).toBeNull();
    for (const t of ["= Début du rapport\n\nDeux mots. Et une phrase de plus.", "Tout a changé avant. Deux mots.\n\nLa suite du rapport est ici.\n"]) {
      const p = undoPlace(t, u)!;
      expect(t.slice(0, p.from) + p.insert + t.slice(p.to)).toBe(t.replace("Deux mots.", "Un mot."));
    }
  });

  it("passage retouché depuis : les retouches sont gardées ; mêmes mots : on demande ; jamais ailleurs", () => {
    const before = "= Début du rapport\n\nPremière phrase de départ.\nDeuxième ligne.\nTroisième ligne.\n\nLa suite du rapport est ici.\n";
    const u = makeUndo(before, { file: "a.typ", search: "Première phrase de départ.", replace: "Première phrase écrite par l'IA.\nUne ligne ajoutée par l'IA.\nEncore une ligne de l'IA." })!;
    const after = before.replace(u.old, u.neu);
    const run = (s: string) => { const p = undoPlan(s, u); return p && { sure: p.sure, already: !!p.already, text: s.slice(0, p.from) + p.insert + s.slice(p.to) }; };
    expect(run(after)).toEqual({ sure: true, already: false, text: before });
    // Everything around was rewritten too: still found.
    expect(run(after.replace("Début du rapport", "Autre titre").replace("Deuxième ligne.", "Ligne deux, revue."))).toMatchObject({ sure: true, text: before.replace("Début du rapport", "Autre titre").replace("Deuxième ligne.", "Ligne deux, revue.") });
    // A line of the user in the middle of the AI's text: same place as what goes away, so we ask, and say what would be lost.
    const mixed = undoPlan(after.replace("Une ligne ajoutée par l'IA.", "Une ligne ajoutée par moi."), u)!;
    expect(mixed.sure).toBe(false);
    expect(mixed.now).toContain("par moi");
    expect(run(after.replace("Une ligne ajoutée par l'IA.", "Une ligne ajoutée par moi."))!.text).toBe(before);
    expect(run(before)).toEqual({ sure: true, already: true, text: before }); // already restored
    expect(undoPlan("= Autre document\n\nRien à voir avec le reste.\n", u)).toBeNull();
  });

  it("retouche à côté des mots de l'IA : gardée sans question", () => {
    const line = (w: string, end: string) => `Avant, un texte assez long.\n\nLe chat ${w} dort sur le lit de la chambre${end}\nLe chien reste dehors toute la nuit.\n\nAprès, un autre texte assez long.\n`;
    const both = "Le chat noir dort sur le lit de la chambre.\nLe chien reste dehors toute la nuit.";
    const u = makeUndo(line("noir", "."), { file: "a", search: both, replace: both.replace("noir", "blanc") })!;
    const now = line("blanc", ".").replace("toute la nuit", "jusqu'au matin");
    const p = undoPlan(now, u)!;
    expect(p.sure).toBe(true);
    expect(now.slice(0, p.from) + p.insert + now.slice(p.to)).toBe(line("noir", ".").replace("toute la nuit", "jusqu'au matin"));
  });

  it("une suppression est remise au bon endroit ; un ajout à la fin est retiré ; fins de ligne Windows comprises", () => {
    const before = "Début du texte assez long.\r\nÀ SUPPRIMER\r\nSuite du texte assez longue.";
    const u = makeUndo(before, { file: "a", search: "À SUPPRIMER", replace: "" })!;
    const now = "Début du texte assez long.\n\nSuite du texte assez longue.";
    const p = undoPlace(now, u)!;
    expect(now.slice(0, p.from) + p.insert + now.slice(p.to)).toBe(before.replace(/\r\n/g, "\n"));
    expect(undoPlace("Tout autre chose.", u)).toBeNull();
    const add = makeUndo("a\nb", { file: "a", search: "", replace: "= Fin" })!;
    const q = undoPlace("a\nb\n= Fin", add)!;
    expect("a\nb\n= Fin".slice(0, q.from) + q.insert + "a\nb\n= Fin".slice(q.to)).toBe("a\nb");
  });

  /** Accepts like the panel: possible question (which also records how to undo), application, decision. */
  const reply = async (content: string) => { askAi(ROOT, "fais-le"); await wait(); asked.at(-1)!.answer(content); await wait(80); return { id: chat().id, index: chat().msgs.length - 1 }; };
  const acceptInFile = async (id: string, index: number, i: number, e: { file: string; search: string; replace: string }) => {
    expect(await mayAccept(ROOT, reviewKey(id, index, i))).toBe(true);
    const r = applyEdit(text(e.file) ?? null, e);
    if (!r.ok) throw new Error(r.reason);
    if (text(e.file) === undefined) { await api.createFile(ROOT, e.file, r.text); disk.files.set(e.file, r.text); useStore.setState((s) => ({ projects: { ...s.projects, [ROOT]: { ...s.projects[ROOT]!, tree: [...s.projects[ROOT]!.tree, { path: e.file, is_dir: false, kind: "typst", size: 1 }] } } })); }
    else useStore.setState((s) => ({ projects: { ...s.projects, [ROOT]: { ...s.projects[ROOT]!, buffers: { ...s.projects[ROOT]!.buffers, [e.file]: r.text }, saved: { ...s.projects[ROOT]!.saved, [e.file]: disk.files.get(e.file)! } } } }));
    decide(ROOT, reviewKey(id, index, i), "ok");
  };

  it("« Tout annuler » remet les textes de tous les fichiers et met le fichier créé à la corbeille", async () => {
    const edits = [
      { file: "main.typ", search: "Texte un.", replace: "TEXTE UN." }, { file: "main.typ", search: "Texte deux.", replace: "TEXTE DEUX." },
      { file: "intro.typ", search: "Bonjour.", replace: "" }, { file: "nouveau.typ", search: "", replace: "= Nouveau" },
    ];
    const { id, index } = await reply(edits.map((e) => block(e.file, e.search, e.replace)).join("\n"));
    const before = { main: text("main.typ"), intro: text("intro.typ") };
    for (const [i, e] of edits.entries()) await acceptInFile(id, index, i, e);
    expect(text("main.typ")).toContain("TEXTE UN.");
    expect(chat().msgs[index]!.edits).toEqual(["ok", "ok", "ok", "ok"]);
    const n = await undoAccepted(ROOT, id, index, [0, 1, 2, 3]);
    expect(n).toBe(4);
    expect(text("main.typ")).toBe(before.main);
    expect(text("intro.typ")).toBe(before.intro);
    expect(disk.trash).toContain("nouveau.typ");
    expect(chat().msgs[index]!.edits).toEqual(["undone", "undone", "undone", "undone"]);
    expect(useStore.getState().toasts.some((x) => x.text.startsWith("Pas annulées"))).toBe(false);
    // None of this is sent to the AI, except the state.
    askAi(ROOT, "suite"); await wait();
    expect(JSON.stringify(asked.at(-1)!.req.messages)).not.toContain('"undo"');
  });

  it("un passage réécrit à la main depuis n'est pas touché, et c'est dit", async () => {
    const e = { file: "intro.typ", search: "Bonjour.", replace: "Bonsoir." };
    const { id, index } = await reply(block(e.file, e.search, e.replace));
    await acceptInFile(id, index, 0, e);
    const mine = "= Intro\n\nBonne nuit à tous.\n";
    useStore.setState((s) => ({ projects: { ...s.projects, [ROOT]: { ...s.projects[ROOT]!, buffers: { ...s.projects[ROOT]!.buffers, "intro.typ": mine } } } }));
    expect(await undoAccepted(ROOT, id, index, [0])).toBe(0);
    expect(text("intro.typ")).toBe(mine);
    expect(chat().msgs[index]!.edits).toEqual(["ok"]);
    expect(useStore.getState().toasts.some((x) => x.text.startsWith("Pas annulées : 1"))).toBe(true);
  });

  it("un fichier créé puis retouché à la main n'est pas jeté", async () => {
    const { id, index } = await reply(block("nouveau.typ", "", "= Nouveau"));
    await acceptInFile(id, index, 0, { file: "nouveau.typ", search: "", replace: "= Nouveau" });
    disk.files.set("nouveau.typ", "= Nouveau\nMon travail.");
    expect(await undoAccepted(ROOT, id, index, [0])).toBe(0);
    expect(disk.trash).toEqual([]);
    expect(disk.files.get("nouveau.typ")).toContain("Mon travail.");
  });

  it("les boutons apparaissent seulement sur ce qui est accepté", () => {
    const content = [block("a.typ", "x", "y"), block("b.typ", "x", "y"), block("c.typ", "x", "y")].join("\n");
    const html = (edits: ("ok" | "undone" | "todo")[]) => renderToStaticMarkup(createElement(AiBubbleForTest, { m: { role: "assistant", content, edits }, root: ROOT, chatId: "c", index: 1 }));
    expect(html(["ok", "ok", "undone"]).match(/data-undo=/g)).toHaveLength(2);
    expect(html(["ok", "ok", "undone"])).toContain("data-undo-all");
    expect(html(["ok", "ok", "undone"])).toContain("↶ Annulée");
    expect(html(["ok", "todo", "todo"])).not.toContain("data-undo-all");
    expect(html(["todo", "todo", "todo"])).not.toContain("data-undo=");
    // Summary: everything suggested, then only what stayed accepted.
    const summary = (edits: ("ok" | "undone" | "todo")[]) => html(edits).match(/data-summary[^]*?<\/span><\/span><\/span>/)![0].replace(/<[^>]*>/g, "");
    expect(summary(["ok", "todo", "todo"])).toContain("3 modification(s) proposée(s) +3 −3");
    expect(summary(["ok", "ok", "undone"])).toContain("2 fichiers modifiés +2 −2");
    expect(summary(["ok", "undone", "undone"])).toContain("1 fichier modifié +1 −1");
  });
});

describe("discussions supprimées, stockage plein", () => {
  it("supprimer une discussion retire ses modifications en attente de l'éditeur, pas celles des autres", async () => {
    askAi(ROOT, "fais-le"); await wait(); asked.at(-1)!.answer(block("main.typ", "Texte un.", "A.")); await wait(80);
    const first = chat().id;
    storeChats(ROOT, newChat(loadChats(ROOT)));
    askAi(ROOT, "fais-le"); await wait(); asked.at(-1)!.answer(block("main.typ", "Texte deux.", "B.")); await wait(80);
    expect(reviewsFor(ROOT, "main.typ").map((r) => r.replace)).toEqual(["A.", "B."]);
    storeChats(ROOT, deleteChat(loadChats(ROOT), first));
    expect(reviewsFor(ROOT, "main.typ").map((r) => r.replace)).toEqual(["B."]);
  });

  it("supprimer une discussion pendant que l'IA répond : la réponse est coupée, rien n'arrive ensuite", async () => {
    const stop = vi.spyOn(api, "aiStop").mockResolvedValue(true);
    askAi(ROOT, "fais-le"); await wait();
    storeChats(ROOT, deleteChat(loadChats(ROOT), chat().id));
    expect(stop).toHaveBeenCalledWith(asked[0]!.req.requestId);
    asked[0]!.answer(block("main.typ", "Texte un.", "A.")); await wait(80);
    expect(reviewsFor(ROOT, "main.typ")).toEqual([]);
    expect(loadChats(ROOT).chats).toEqual([]);
  });

  it("stockage plein : la réponse reste là, on est prévenu une fois, et tout est enregistré dès qu'il y a de la place", async () => {
    askAi(ROOT, "Un"); await wait();
    const write = localStorage.setItem;
    localStorage.setItem = () => { throw new Error("QuotaExceededError"); };
    asked[0]!.answer("Réponse précieuse"); await wait(50);
    expect(chat().msgs.at(-1)!.content).toBe("Réponse précieuse");
    askAi(ROOT, "Deux"); await wait(); asked[1]!.answer("Encore une"); await wait(50);
    expect(chat().msgs.map((m) => m.content)).toEqual(["Un", "Réponse précieuse", "Deux", "Encore une"]);
    const warned = useStore.getState().toasts.filter((x) => x.text.startsWith("Plus de place"));
    expect(warned).toHaveLength(1);
    for (const dict of [EN, DE]) expect(dict[warned[0]!.text]).toBeTruthy();
    localStorage.setItem = write;
    const id = chat().id;
    storeChats(ROOT, newChat(loadChats(ROOT)));
    expect(JSON.parse(localStorage.getItem(`typhive.ai.chats:${ROOT}`)!).chats.find((c: { id: string }) => c.id === id).msgs).toHaveLength(4);
  });
});

describe("réponse coupée par le service", () => {
  it("c'est dit, les modifications entières restent, le bloc inachevé disparaît", async () => {
    askAi(ROOT, "fais-le"); await wait();
    asked[0]!.answer(`Voilà.\n\n${block("main.typ", "Texte un.", "Mieux.")}\n\nPourquoi : suite.\n<<<<<<< main.typ\nTexte deux.\n=======\nTexte co\n\n${CUT_MARK}`);
    await wait(80);
    const m = chat().msgs.at(-1)!;
    expect(m.cut).toBe(true);
    expect(parseEdits(m.content)).toMatchObject({ text: "Voilà.", edits: [{ replace: "Mieux." }] });
    expect(m.content).not.toMatch(/Texte co|typhive:/);
    const asks: string[] = [];
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m, root: ROOT, chatId: "c", index: 1, onAsk: (q: string) => void asks.push(q) }));
    expect(html).toContain("data-cut");
    expect(html).toContain("Demander la suite");
  });

  it("coupée dans sa première modification : pas de bulle vide, et rien à accepter", async () => {
    askAi(ROOT, "fais-le"); await wait();
    asked[0]!.answer(`Pourquoi : x.\n<<<<<<< main.typ\nTexte un.\n=======\nMi${CUT_MARK}`); await wait(80);
    expect(chat().msgs.at(-1)).toMatchObject({ cut: true, content: expect.stringContaining("coupée avant la fin") });
    expect(reviewsFor(ROOT, "main.typ")).toEqual([]);
  });

  it("une réponse entière n'est pas touchée ; la marque est celle du moteur ; les phrases sont traduites", () => {
    const whole = block("a.typ", "x", "y");
    expect(takeCut(whole)).toEqual({ text: whole, cut: false });
    expect(takeCut(`Le texte ${CUT_MARK} cité au milieu`).cut).toBe(false);
    expect(readFileSync("crates/typhive-core/src/ai.rs", "utf8")).toContain(`CUT_MARK: &str = "\\n\\n${CUT_MARK}"`);
    for (const k of ["La réponse a été coupée avant la fin de sa première modification : il n'en reste rien d'utilisable.", "Demander la suite",
      "⚠ Réponse incomplète : il peut manquer des modifications.", "Beaucoup de texte à lire : réponse plus lente.", "Aucune modification proposée : vos fichiers n'ont pas changé.",
      "Ta réponse a été coupée. Donne seulement la suite, sans refaire les modifications déjà proposées.",
      "La réponse de l'IA a été coupée avant son premier mot : la demande est trop longue pour ce modèle. Demandez une chose à la fois, ou changez de modèle.",
      "Pas vérifiable : une erreur était déjà là avant cette modification (corrigez-la d'abord, mode 🐞), ou le document n'utilise pas ce fichier."]) for (const dict of [EN, DE]) expect(dict[k], k).toBeTruthy();
  });
});

describe("créer un fichier qui porte le nom d'un autre", () => {
  it("« annexes/intro.typ » est créé ; « intro.typ » n'est pas touché", async () => {
    askAi(ROOT, "fais-le"); await wait(); asked[0]!.answer(block("annexes/intro.typ", "", "= Annexe")); await wait(80);
    expect(reviewsFor(ROOT, "intro.typ")).toEqual([]); // nothing to add to the existing file
    const html = renderToStaticMarkup(createElement(AiBubbleForTest, { m: chat().msgs.at(-1)!, root: ROOT, chatId: chat().id, index: 1 }));
    expect(html).toContain("annexes/intro.typ");
  });
});

describe("expliquer une erreur, demander sur une sélection", () => {
  const d = { severity: "error" as const, file: "intro.typ", line: 3, column: 1, end_line: 3, end_column: 2, message: "unknown variable: distance", hints: ["try quotes"] };

  it("« Expliquer » envoie l'erreur en mode débogage, avec le modèle normal, et ouvre le panneau", async () => {
    useStore.setState((s) => ({ panel: "files", sidebarOpen: false, projects: { ...s.projects, [ROOT]: { ...s.projects[ROOT]!, compile: { ...s.projects[ROOT]!.compile, diagnostics: [d] } } } }));
    askAi(ROOT, explainQuestion(d, "main.typ"), { debug: true });
    await wait();
    const r = asked[0]!.req;
    expect(r.debug).toBe(true);
    expect(r.model).toBe("gemini-flash-latest");
    expect(r.problems).toContain("erreur intro.typ:3:1 : unknown variable: distance");
    expect(r.messages.at(-1)!.content).toBe("Explique simplement cette erreur et corrige-la : intro.typ:3 : unknown variable: distance (try quotes)");
    expect(useStore.getState()).toMatchObject({ panel: "ai", sidebarOpen: true });
  });

  it("le bouton est dans la liste des problèmes seulement si l'assistant est activé", () => {
    const html = (on: boolean) => {
      prefs({ aiEnabled: on });
      const s = useStore.getState();
      Object.assign(useStore.getInitialState(), { settings: s.settings, problemsOpen: true, panes: [ROOT], focus: 0, projects: { [ROOT]: { ...project(), compile: { ...project().compile, diagnostics: [d] } } } });
      return renderToStaticMarkup(createElement(ProblemsPanel));
    };
    expect(html(true)).toContain("data-explain");
    expect(html(false)).not.toContain("data-explain");
  });

  it("assistant désactivé ou hors ligne : rien ne part, et c'est dit", async () => {
    prefs({ aiEnabled: false });
    expect(askAi(ROOT, "x")).toBe(false);
    prefs({}); useStore.setState({ online: false });
    expect(askAi(ROOT, "x")).toBe(false);
    await wait();
    expect(asked).toEqual([]);
    expect(useStore.getState().toasts).toHaveLength(2);
  });

  it("clic droit : la question contient le fichier, les lignes et le passage ; un passage énorme est coupé", () => {
    const tr = (k: string, v: Record<string, string | number>) => k.replace(/\{(\w+)\}/g, (_, x: string) => String(v[x]));
    const s = { file: "intro.typ", text: "Bonjour $x$.", line1: 3, line2: 4 };
    for (const [a] of SELECTION_ACTIONS) {
      const q = selectionQuestion(a, s, tr);
      expect(q).toContain("« intro.typ » (lignes 3–4)");
      expect(q).toContain("```typst\nBonjour $x$.\n```");
    }
    expect(selectionQuestion("shorten", { ...s, text: "a".repeat(SELECTION_MAX * 2) }, tr).length).toBeLessThan(SELECTION_MAX + 300);
  });

  it("les nouvelles phrases données par t() sont traduites", () => {
    const tr = (dict: Record<string, string>) => (k: string) => { expect(dict[k], k).toBeTruthy(); return dict[k]!; };
    for (const dict of [EN, DE]) for (const [a, label] of SELECTION_ACTIONS) { expect(dict[label], label).toBeTruthy(); selectionQuestion(a, { file: "a", text: "b", line1: 1, line2: 1 }, tr(dict)); }
  });
});
