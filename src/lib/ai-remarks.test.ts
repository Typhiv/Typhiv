// Relecture de tout le document par l'IA : découpage, réponses abîmées, passage retrouvé, et le parcours complet avec une fausse IA.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type AiRequest, type CompileOutput } from "../api";
import { clearAiRemarks, continueAiReview, decideSuggestion, loadSuggestions, startAiReview, stopAiReview } from "../actions";
import { SuggestionList } from "../components/Suggestions";
import { emptyProject, getProject, useStore } from "../store";
import { tellLive } from "./ai-live";
import { clearReviews, hasReview } from "./ai-review";
import { CUT_MARK } from "./ai-edits";
import { cutParts, findExcerpt, isPlain, loadRemarks, parseRemarks, partMessage, PART_MAX, usableFix, type AiRemark } from "./ai-remarks";
import { answerModal, installFakeApi, until, type FakeDisk } from "./fake-api";
import { setLocked } from "./readonly";
import { suggestionKey } from "./suggestions";

const one = (x: { type?: string; extrait: string; probleme?: string; correction?: string }) =>
  `REMARQUE\nTYPE : ${x.type ?? "logique"}\nEXTRAIT : ${x.extrait}\nPROBLEME : ${x.probleme ?? "On ne comprend pas."}\nCORRECTION : ${x.correction ?? "AUCUNE"}\n`;

describe("découper le document", () => {
  const para = (n: number, len = 400) => `Paragraphe ${n}. ${"mot ".repeat(len / 4)}`;
  const long = Array.from({ length: 60 }, (_, i) => (i % 10 === 0 ? `== Titre ${i}\n\n` : "") + para(i)).join("\n\n");
  const whole = (files: { file: string; text: string }[], parts: ReturnType<typeof cutParts>) => {
    for (const f of files) expect(parts.flat().filter((p) => p.file === f.file).map((p) => f.text.slice(p.from, p.to)).join("")).toBe(f.text);
  };
  it("rien n'est perdu ni relu deux fois, et aucune partie n'est trop longue", () => {
    const files = [{ file: "a.typ", text: long }, { file: "vide.typ", text: "  \n" }, { file: "b.typ", text: "Court." }, { file: "c.typ", text: long }];
    const parts = cutParts(files, 3000);
    whole(files.filter((f) => f.text.trim()), parts);
    expect(parts.length).toBeGreaterThan(10);
    for (const p of parts) expect(p.reduce((n, x) => n + x.to - x.from, 0)).toBeLessThanOrEqual(3000);
    // Jamais au milieu d'un paragraphe quand ils sont assez courts.
    for (const p of parts.flat().filter((x) => x.file === "a.typ")) expect(long.slice(p.from)).toMatch(/^(==|Paragraphe)/);
  });
  it("petits chapitres réunis dans une seule demande ; un paragraphe géant est coupé entre deux phrases", () => {
    expect(cutParts([1, 2, 3, 4].map((n) => ({ file: `${n}.typ`, text: para(n) })), PART_MAX)).toHaveLength(1);
    const text = "Une phrase assez courte. ".repeat(400);
    const parts = cutParts([{ file: "a.typ", text }], 2000);
    whole([{ file: "a.typ", text }], parts);
    for (const p of parts) expect(text.slice(p[0]!.from, p[0]!.to).trim()).toMatch(/^Une phrase.*courte\.$/s);
    const emoji = "😀".repeat(3000);
    for (const p of cutParts([{ file: "a.typ", text: emoji }], 1001).flat()) expect(emoji.slice(p.from, p.to)).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
    const win = long.replace(/\n/g, "\r\n");
    whole([{ file: "a.typ", text: win }], cutParts([{ file: "a.typ", text: win }], 3000));
  });
  it("la question donne le plan, les résumés d'avant et le texte de la partie seulement", () => {
    const m = partMessage({ n: 2, total: 3, pieces: [{ file: "b.typ", from: 5, to: 9 }], texts: { "b.typ": "AAAA BBBB CCCC" }, outline: ["- Intro"], before: ["Le pont fait 12 m."], tail: "Fin d'avant." });
    for (const x of ["Partie 2 sur 3", "- Intro", "Partie 1 : Le pont fait 12 m.", "Fin d'avant.", "BBBB", "La suite du document arrive après"]) expect(m).toContain(x);
    expect(m).not.toMatch(/AAAA|CCCC/);
  });
});

describe("lire la réponse de l'IA", () => {
  it("forme demandée, plusieurs lignes, résumé", () => {
    const r = parseRemarks(`${one({ type: "incompréhensible", extrait: "Le pont\nque la charge.", probleme: "Il manque\nun verbe." })}\n${one({ type: "Hors contexte", extrait: "Acheter du pain.", correction: "SUPPRIMER" })}\nRESUME : Un pont de 12 m.`);
    expect(r).toMatchObject({ ok: true, summary: "Un pont de 12 m.", remarks: [{ kind: "unclear", excerpt: "Le pont\nque la charge.", problem: "Il manque un verbe.", fix: null }, { kind: "context", fix: "" }] });
    expect(parseRemarks("RIEN\nRESUME : Rien à dire.")).toMatchObject({ ok: true, remarks: [], summary: "Rien à dire." });
  });
  it("décorée, numérotée, sans titre, avec sa réflexion ou entourée de ``` : lue quand même", () => {
    const r = parseRemarks("<think>REMARQUE faux</think>Voici mes remarques :\n```\n### REMARQUE n° 1\n- **TYPE :** Logique\n- **EXTRAIT** : *Donc* il pleut.\n- **PROBLÈME :** Pas de cause.\n- **CORRECTION :** Il pleut.\n\nType : contradiction\nExtrait : Il fait beau.\nProblème : Il pleuvait.\nCorrection : Aucune.\n```\n**RÉSUMÉ :** Météo.");
    expect(r.remarks).toEqual([
      { kind: "logic", excerpt: "*Donc* il pleut.", problem: "Pas de cause.", fix: "Il pleut." },
      { kind: "conflict", excerpt: "Il fait beau.", problem: "Il pleuvait.", fix: null },
    ]);
    expect(r.summary).toBe("Météo.");
  });
  it("fautes d'orthographe et style écartés, remarque incomplète aussi ; bavardage : forme non suivie", () => {
    expect(parseRemarks(one({ type: "orthographe", extrait: "Les chat dorment." }) + one({ type: "style", extrait: "Phrase lourde." })).remarks).toEqual([]);
    expect(parseRemarks("REMARQUE\nTYPE : logique\nEXTRAIT : Sans raison donnée.").remarks).toEqual([]);
    expect(parseRemarks("Votre texte est très bien écrit, bravo ! Type de document : rapport.").ok).toBe(false);
    expect(parseRemarks("")).toMatchObject({ ok: false, remarks: [] });
  });
  it("réponse coupée : la dernière correction, peut-être tronquée, n'est jamais proposée", () => {
    const r = parseRemarks(one({ extrait: "Première phrase.", correction: "Entière." }) + one({ extrait: "Deuxième phrase.", correction: "Tronq" }) + CUT_MARK);
    expect(r.remarks.map((x) => x.fix)).toEqual(["Entière.", null]);
  });
});

describe("retrouver le passage", () => {
  const T = "= Titre\n\nLe pont tient, car « il pleut »\r\nsouvent l’hiver.\n\nOn recommence.\n\nOn recommence.\n";
  const find = (e: string, from = 0) => findExcerpt({ a: T }, [{ file: "a", from, to: T.length }], e);
  const got = (e: string) => { const r = find(e); return r && T.slice(r.from, r.to); };
  it("retour à la ligne, apostrophe, guillemets et espaces différents", () => {
    expect(got("car « il pleut » souvent l'hiver.")).toBe("car « il pleut »\r\nsouvent l’hiver.");
    expect(got("« Le pont tient, car «il pleut» souvent l'hiver. »")).toBe("Le pont tient, car « il pleut »\r\nsouvent l’hiver.");
  });
  it("jamais deviné : deux fois dans le texte, inventé, trop court, hors de la partie", () => {
    expect(got("On recommence.")).toBeNull();
    expect(got("Le tunnel est fermé depuis mardi matin.")).toBeNull();
    expect(got("pont")).toBeNull();
    expect(find("Le pont tient", 40)).toBeNull();
  });
  it("deux phrases qui se ressemblent dans deux fichiers : le texte exact gagne ; à peine mal recopié : retrouvé ; partout pareil : rien", () => {
    const texts = { a: "Le pont mesure 12 m de long et il est neuf.", b: "Le pont mesure 15 m de long et il est neuf." };
    const all = Object.entries(texts).map(([file, t]) => ({ file, from: 0, to: t.length }));
    expect(findExcerpt(texts, all, texts.b)?.file).toBe("b");
    expect(findExcerpt(texts, all, "Le pont mesure 13 m de long et il est neuf.")).toBeNull();
    expect(findExcerpt({ ...texts, b: "Rien à voir ici, vraiment." }, all.slice(0, 1), "Le pont mesure 12 m de long et il est tout neuf.")?.file).toBe("a");
    expect(findExcerpt({ a: texts.a, b: texts.a }, all, texts.a)).toBeNull();
  });
  it("une correction garde renvois, étiquettes, notes et formules, et reste en Typst", () => {
    expect(usableFix("Voir @fig:pont et $x^2$.", "On voit @fig:pont et $x^2$.")).toBe("On voit @fig:pont et $x^2$.");
    expect(usableFix("Voir @fig:pont.", "Voir la figure.")).toBeNull();
    expect(usableFix("Le $x$ vaut $x$.", "Le $x$ vaut deux.")).toBeNull();
    expect(usableFix("Le pont tient.", "Le pont **tient**.")).toBeNull();
    expect(usableFix("Le pont tient.", "Le pont \\textbf{tient}.")).toBeNull();
    expect(usableFix("Le pont  tient.", "« Le pont tient. »")).toBeNull();
    expect(usableFix("Le pont tient.", "« Le pont casse. »")).toBe("Le pont casse.");
    expect(usableFix("Voir @a.", "")).toBe("");
    expect(usableFix("x", null)).toBeNull();
  });
});

describe("parcours de la relecture", () => {
  const ROOT = "C:/projets/these";
  const MAIN = "= Pont\n\nLe pont mesure 12 m de long et il est neuf.\n\n#include \"fin.typ\"\n\nAcheter du pain et du lait demain.\n";
  const FIN = "= Conclusion\n\nLe pont mesure 15 m de long donc il est rouge.\n";
  let disk: FakeDisk, asked: AiRequest[], replies: (string | Error)[];
  const out = (x: Partial<CompileOutput> = {}): CompileOutput => ({ ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0, files: ["main.typ", "fin.typ"], ...x });
  const prefs = (p: Record<string, unknown>) => useStore.setState((s) => ({ settings: { ...s.settings, prefs: { aiEnabled: true, ...p } } }));
  const remarks = () => (useStore.getState().suggestions[ROOT] ?? []) as AiRemark[];
  const run = () => useStore.getState().aiReview[ROOT];
  const go = async () => { const p = startAiReview(ROOT); await answerModal(true); await p; };

  beforeEach(() => {
    disk = installFakeApi({ "main.typ": MAIN, "fin.typ": FIN, "brouillon.typ": "Un vieux brouillon secret que rien n'utilise, assez long." });
    asked = []; replies = [];
    vi.mocked(api.suggestionsList).mockResolvedValue([]);
    vi.mocked(api.checkCompile).mockImplementation(async () => out());
    vi.mocked(api.outlineDocument).mockResolvedValue([{ file: "main.typ", level: 1, title: "Pont", line: 1 }, { file: "fin.typ", level: 1, title: "Conclusion", line: 1 }]);
    vi.mocked(api.logEvent).mockResolvedValue(undefined as never);
    vi.mocked(api.aiStop).mockResolvedValue(true);
    vi.mocked(api.aiChat).mockImplementation(async (r) => { asked.push(r); const x = replies.shift() ?? "RIEN\nRESUME : rien."; if (x instanceof Error) throw x; return x; });
    clearReviews();
    prefs({});
    useStore.setState({
      notices: [], suggestions: {}, aiReview: {}, toasts: [], user: null, panes: [ROOT], focus: 0, online: true, modal: null,
      projects: { [ROOT]: { ...emptyProject(ROOT), main: "main.typ", tree: ["main.typ", "fin.typ", "brouillon.typ"].map((path) => ({ path, is_dir: false, kind: "typst" as const, size: 1 })) } },
    });
  });
  afterEach(() => { stopAiReview(ROOT); setLocked(ROOT, false); vi.restoreAllMocks(); });

  it("lit seulement le document, dit ce qui part, et laisse ses remarques sans toucher au texte ni au dossier partagé", async () => {
    replies = [one({ type: "hors contexte", extrait: "Acheter du pain et du lait demain.", correction: "SUPPRIMER" })
      + one({ type: "contradiction", extrait: "Le pont mesure 15 m de long donc il est rouge.", probleme: "Plus haut : 12 m." })
      + one({ extrait: "Cette phrase n'existe nulle part dans le texte." }) + "RESUME : pont."];
    const p = startAiReview(ROOT);
    const m = await answerModal(true) as unknown as { message: string };
    await p;
    expect(m.message).toMatch(/Google Gemini : main\.typ, fin\.typ \(/);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ review: true, scope: "none" });
    const sent = asked[0]!.messages[0]!.content;
    expect(sent).toContain("12 m de long");
    expect(sent).toContain("- Conclusion");
    expect(sent).not.toContain("brouillon");
    expect(remarks().map((r) => [r.file, r.kind, isPlain(r)])).toEqual([["main.typ", "context", false], ["fin.typ", "conflict", true]]);
    expect(run()).toMatchObject({ state: "done", found: 2, dropped: 1 });
    // Rouge / vert dans le texte pour une correction ; une simple remarque reste dans le panneau.
    expect(hasReview(ROOT, suggestionKey(remarks()[0]!.id))).toBe(true);
    expect(hasReview(ROOT, suggestionKey(remarks()[1]!.id))).toBe(false);
    expect(disk.files.get("main.typ")).toBe(MAIN);
    expect(api.suggestionSave).not.toHaveBeenCalled();
    expect(useStore.getState().notices).toEqual([]);
  });

  it("accepter change le texte ; « C'est vu » retire la remarque ; une nouvelle relecture ne la redit pas ; Annuler la remet", async () => {
    const reply = one({ type: "hors contexte", extrait: "Acheter du pain et du lait demain.", correction: "SUPPRIMER" }) + one({ extrait: "Le pont mesure 15 m de long donc il est rouge." });
    replies = [reply, reply];
    await go();
    const [a, b] = remarks();
    await decideSuggestion(ROOT, a!, true);
    expect(getProject(ROOT)!.buffers["main.typ"]).not.toContain("Acheter");
    await decideSuggestion(ROOT, b!, false);
    expect(remarks()).toEqual([]);
    expect(loadRemarks(ROOT).list).toEqual([]);
    expect(api.suggestionDelete).not.toHaveBeenCalled();
    await go();
    expect(remarks()).toEqual([]);
    useStore.getState().toasts.find((x) => x.action?.label === "Annuler")!.action!.run();
    expect(remarks().map((r) => r.id)).toEqual([b!.id]);
    expect(loadRemarks(ROOT).no).toEqual([]);
  });

  it("gardées à la réouverture du projet ; « Tout retirer » puis « Annuler »", async () => {
    replies = [one({ extrait: "Le pont mesure 15 m de long donc il est rouge." }) + one({ extrait: "Le pont mesure 12 m de long et il est neuf." })];
    await go();
    useStore.setState({ suggestions: {} });
    await loadSuggestions(ROOT);
    expect(remarks()).toHaveLength(2);
    clearAiRemarks(ROOT);
    expect(remarks()).toEqual([]);
    useStore.getState().toasts.find((x) => x.action?.label === "Annuler")!.action!.run();
    expect(remarks()).toHaveLength(2);
    expect(loadRemarks(ROOT).list).toHaveLength(2);
  });

  it("une correction qui ne compile pas n'est jamais montrée : il reste la remarque ; les bonnes sont gardées", async () => {
    vi.mocked(api.checkCompile).mockImplementation(async (r) => (Object.values(r.overlay).some((t) => t.includes("#casse"))
      ? out({ ok: false, diagnostics: [{ severity: "error", message: "unknown variable: casse", file: "fin.typ", line: 3 } as never] }) : out()));
    replies = [one({ extrait: "Le pont mesure 15 m de long donc il est rouge.", correction: "Le pont #casse est rouge." }) + one({ extrait: "Le pont mesure 12 m de long et il est neuf.", correction: "Le pont neuf mesure 12 m." })];
    await go();
    expect(remarks().map(isPlain)).toEqual([true, false]);
    // L'essai lui-même impossible : rien n'est prouvé, donc pas de correction.
    useStore.setState({ suggestions: {} }); localStorage.clear();
    vi.mocked(api.checkCompile).mockImplementation(async (r) => { if (JSON.stringify(r.overlay).includes("neuf mesure")) throw new Error("moteur"); return out(); });
    replies = [one({ extrait: "Le pont mesure 12 m de long et il est neuf.", correction: "Le pont neuf mesure 12 m." })];
    await go();
    expect(remarks().map(isPlain)).toEqual([true]);
  });

  it("long document : le résumé de la première partie sert à la suivante ; une panne garde tout, « Continuer » reprend là", async () => {
    const big = Array.from({ length: 80 }, (_, i) => `Phrase numéro ${i} du chapitre. ${"mot ".repeat(60)}`).join("\n\n");
    disk.files.set("main.typ", big);
    const total = cutParts([{ file: "main.typ", text: big }, { file: "fin.typ", text: FIN }]).length;
    expect(total).toBeGreaterThan(1);
    replies = [one({ extrait: "Phrase numéro 3 du chapitre." }) + "RESUME : Le pont fait 12 m.", new Error("Quota dépassé\n--\nHTTP 403 : quota")];
    await go();
    expect(run()).toMatchObject({ state: "failed", part: 2, total, found: 1 });
    expect(run()!.error).toContain("Quota");
    expect(remarks()).toHaveLength(1);
    expect(asked[1]!.messages[0]!.content).toContain("Partie 1 : Le pont fait 12 m.");
    await continueAiReview(ROOT);
    expect(run()).toMatchObject({ state: "done", part: total, found: 1 });
    expect(asked).toHaveLength(total + 1);
    expect(asked[2]!.messages[0]!.content).toBe(asked[1]!.messages[0]!.content);
  });

  it("service surchargé : l'autre modèle prend le relais, jamais les deux ensemble", async () => {
    replies = [new Error("Surchargé\n--\nHTTP 503 : overloaded"), one({ extrait: "Le pont mesure 15 m de long donc il est rouge." })];
    await go();
    expect(asked.map((r) => r.model)).toEqual(["gemini-flash-latest", "gemini-flash-lite-latest"]);
    expect(remarks()).toHaveLength(1);
  });

  it("réponse sans forme : redemandée une fois ; encore ratée : dit clairement", async () => {
    replies = ["Très beau texte !", one({ extrait: "Le pont mesure 15 m de long donc il est rouge." })];
    await go();
    expect(asked[1]!.messages).toHaveLength(3);
    expect(remarks()).toHaveLength(1);
    replies = ["Bravo.", "Encore bravo."];
    await go();
    expect(run()).toMatchObject({ state: "failed" });
    expect(run()!.error).toContain("forme demandée");
  });

  it("au fil de l'eau : chaque remarque apparaît dès qu'elle est finie, une seule fois, et la réponse complète n'ajoute que ce qui manque", async () => {
    let answer!: (s: string) => void;
    vi.mocked(api.aiChat).mockImplementation((r) => { asked.push(r); return new Promise((ok) => { answer = ok; }); });
    const p = startAiReview(ROOT);
    await answerModal(true);
    await until(() => asked.length === 1, "demande envoyée");
    const id = asked[0]!.requestId!, say = (text: string, x = id) => tellLive({ id: x, kind: "text", text });
    const A = one({ type: "hors contexte", extrait: "Acheter du pain et du lait demain.", correction: "SUPPRIMER" }), B = one({ extrait: "Le pont mesure 15 m de long donc il est rouge." });
    tellLive({ id, kind: "start", text: "" });
    say("<think>REMARQUE\nTYPE : logique\nEXTRAIT : Le pont mesure 12 m de long et il est neuf.\nPROBLEME : non.\nREMARQUE\n");
    say("</think>" + A.slice(0, 60));
    await new Promise((ok) => setTimeout(ok, 30));
    expect(remarks()).toEqual([]); // ni la réflexion, ni une remarque pas finie
    say(A.slice(60) + "REMARQUE\nTYPE : logi");
    await until(() => remarks().length === 1, "première remarque montrée pendant que l'IA écrit");
    expect(remarks()[0]!.after).toBe("");
    expect(run()).toMatchObject({ state: "running", found: 1 });
    say(B, "autre-demande"); // une discussion en même temps : pas pour nous
    const text = A + B + one({ extrait: "Cette phrase n'existe nulle part dans le texte." }) + "RESUME : pont.";
    // Un nouvel essai recommence la réponse : rien n'est montré deux fois.
    tellLive({ id, kind: "start", text: "" });
    say(A + B + "REMARQUE\n");
    await until(() => remarks().length === 2, "deuxième remarque");
    answer(text);
    await p;
    expect(remarks().map((r) => r.file)).toEqual(["main.typ", "fin.typ"]);
    expect(run()).toMatchObject({ state: "done", found: 2, dropped: 1 });
    expect(loadRemarks(ROOT).list).toHaveLength(2);
  });

  it("au fil de l'eau puis Arrêter ou panne : ce qui est montré reste, et « Continuer » ne le redit pas", async () => {
    let fail!: (e: Error) => void;
    vi.mocked(api.aiChat).mockImplementationOnce((r) => { asked.push(r); return new Promise((_, no) => { fail = no; }); });
    const A = one({ extrait: "Acheter du pain et du lait demain." }), B = one({ extrait: "Le pont mesure 15 m de long donc il est rouge." });
    const p = startAiReview(ROOT);
    await answerModal(true);
    await until(() => asked.length === 1, "demande envoyée");
    tellLive({ id: asked[0]!.requestId!, kind: "text", text: A + "REMARQUE\n" });
    await until(() => remarks().length === 1, "remarque montrée");
    fail(new Error("HTTP 401 : clé refusée"));
    await p;
    expect(run()).toMatchObject({ state: "failed", found: 1 });
    replies = [A + B + "RESUME : fini."];
    await continueAiReview(ROOT);
    expect(remarks()).toHaveLength(2);
    expect(run()).toMatchObject({ state: "done", found: 2 });
  });

  it("Arrêter : la réponse qui arrive ensuite est ignorée, et l'appel est coupé", async () => {
    let answer!: (s: string) => void;
    vi.mocked(api.aiChat).mockImplementation((r) => { asked.push(r); return new Promise((ok) => { answer = ok; }); });
    const p = startAiReview(ROOT);
    await answerModal(true);
    await until(() => asked.length === 1, "demande envoyée");
    stopAiReview(ROOT);
    expect(api.aiStop).toHaveBeenCalledWith(asked[0]!.requestId);
    answer(one({ extrait: "Le pont mesure 15 m de long donc il est rouge." }));
    await p;
    expect(remarks()).toEqual([]);
    expect(run()).toMatchObject({ state: "stopped" });
  });

  it("projet fermé ou texte changé pendant la relecture : rien de faux n'apparaît", async () => {
    vi.mocked(api.aiChat).mockImplementation(async () => {
      disk.files.set("fin.typ", "Tout a été réécrit, il ne reste rien d'avant.");
      return one({ extrait: "Le pont mesure 15 m de long donc il est rouge." }) + one({ extrait: "Le pont mesure 12 m de long et il est neuf." });
    });
    await go();
    expect(remarks().map((r) => r.file)).toEqual(["main.typ"]);
    useStore.setState({ suggestions: {} });
    vi.mocked(api.aiChat).mockImplementation(async () => { useStore.setState({ projects: {} }); return one({ extrait: "Acheter du pain et du lait demain." }); });
    await go();
    expect(run()).toBeUndefined();
    expect(remarks()).toEqual([]);
  });

  it("permissions : fichier ouvert seulement ; aucun fichier, hors ligne, désactivée, copier-coller, lecture seule : rien ne part", async () => {
    prefs({ aiScope: "file" });
    useStore.setState((s) => ({ projects: { [ROOT]: { ...s.projects[ROOT]!, active: "fin.typ" } } }));
    await go();
    const sent = asked[0]!.messages[0]!.content;
    expect(sent).toContain("15 m de long");
    expect(sent).not.toMatch(/12 m|- Pont/); // ni le texte ni le plan des autres fichiers
    asked = [];
    prefs({ aiScope: "none" }); await startAiReview(ROOT);
    prefs({ aiEnabled: false }); await startAiReview(ROOT);
    prefs({ aiProvider: "web" }); await startAiReview(ROOT);
    prefs({}); useStore.setState({ online: false }); await startAiReview(ROOT);
    useStore.setState({ online: true }); setLocked(ROOT, true); await startAiReview(ROOT);
    setLocked(ROOT, false);
    const p = startAiReview(ROOT); await answerModal(false); await p; // « Annuler »
    expect(asked).toEqual([]);
  });

  it("remarque sur du code : écartée ; fichier de réglages sans texte : pas envoyé", async () => {
    vi.mocked(api.spellZones).mockImplementation(async (t) => ({ ranges: t === FIN ? [{ from: 0, to: 5 }] : [{ from: 8, to: 60 }], langs: [] }));
    replies = [one({ extrait: "Acheter du pain et du lait demain." }) + one({ extrait: "Le pont mesure 12 m de long et il est neuf." })];
    await go();
    expect(asked[0]!.messages[0]!.content).not.toContain("15 m");
    expect(remarks().map((r) => r.before)).toEqual(["Le pont mesure 12 m de long et il est neuf."]);
  });

  it("le panneau : remarque simple sans « Accepter », bouton absent si l'IA est désactivée", async () => {
    replies = [one({ type: "incompréhensible", extrait: "Le pont mesure 15 m de long donc il est rouge.", probleme: "Aucun lien avec la couleur." })];
    await go();
    const init = useStore.getInitialState(), saved = { ...init };
    const html = () => {
      Object.assign(init, useStore.getState());
      try { return renderToStaticMarkup(createElement(SuggestionList, { project: getProject(ROOT)! })); } finally { Object.assign(init, saved); }
    };
    for (const x of ["Phrase incompréhensible", "Aucun lien avec la couleur.", "C&#x27;est vu", "Signaler cette réponse"]) expect(html()).toContain(x);
    expect(html()).not.toContain("✓ Accepter");
    useStore.setState({ aiReview: {} });
    expect(html()).toContain("ai-review");
    prefs({ aiEnabled: false });
    expect(html()).not.toContain("ai-review");
  });
});
