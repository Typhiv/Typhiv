// « Corrige mon bug » : Typhive cherche d'abord seul (aussitôt, rien n'est envoyé), puis l'IA en UNE réponse, les étapes en dernier.
// Et ce qui a figé Typhive en décembre 2026 : fenêtre de fichiers qui ne s'ouvre pas, moteur qui ne répond plus.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gitCommit, leaveProjectDetailed, openProjectAt, requestCompile, saveAll, setBuffer } from "../actions";
import { LEAVE_WAIT_MS } from "../actions/projects";
import { api, type CompileRequest, type Diag } from "../api";
import { askAi, forgetModelLimits, stopAi } from "../panels/AiPanel";
import { getProject, updateProject, useStore } from "../store";
import { isFixRequest, loadChats, toSend } from "./ai";
import { applyEdit, changeBlocks, parseEdits } from "./ai-edits";
import { open, save } from "./dialog";
import { answerModal, installFakeApi, until, type FakeDisk } from "./fake-api";

const ROOT = "C:/projets/debogage";
const INTRO = `Le moteur (@fig:plaque_signaletique).

#figure(
  image("assets/plaque_signaletique.jpg"),
  caption: [Plaque],
)<fig:plaque_signaletiqu>
`;
let disk: FakeDisk;
const missing = (text: string): Diag[] => {
  // Faux Typst : un renvoi sans étiquette, ou un « #casse », est une erreur.
  const out: Diag[] = [];
  text.split("\n").forEach((l, i) => {
    for (const m of l.matchAll(/@([\w:]+)/g)) if (!text.includes(`<${m[1]}>`)) out.push({ severity: "error", file: "intro.typ", line: i + 1, column: m.index! + 1, end_line: i + 1, end_column: m.index! + 1 + m[0].length, message: `label \`<${m[1]}>\` does not exist in the document`, hints: [] });
    if (l.includes("#casse")) out.push({ severity: "error", file: "intro.typ", line: i + 1, column: l.indexOf("#casse") + 2, end_line: i + 1, end_column: l.indexOf("#casse") + 7, message: "unknown variable: casse", hints: [] });
  });
  return out;
};
const compile = async (r: CompileRequest) => { const d = missing(r.overlay["intro.typ"] ?? disk.files.get("intro.typ")!); return { ok: !d.length, superseded: false, pages: [], diagnostics: d, ms: 1, words: 0 }; };
const chat = () => { const d = loadChats(ROOT); return d.chats.find((c) => c.id === d.current)!; };
const last = () => chat().msgs.at(-1)!;
const answered = (n = 2) => until(() => (loadChats(ROOT).chats[0]?.msgs.length ?? 0) === n, "réponse", 3000);

async function start(intro: string) {
  disk = installFakeApi({ "main.typ": '#include "intro.typ"', "intro.typ": intro, "assets/plaque_signaletique.jpg": "x" });
  vi.mocked(api.compile).mockImplementation(compile);
  vi.mocked(api.checkCompile).mockImplementation(compile);
  vi.mocked(api.aiAgentSystem).mockResolvedValue("consignes");
  vi.mocked(api.aiAgentStep).mockResolvedValue({ text: "Je ne sais pas.", calls: [], cut: false, raw: null, tokens: 0 });
  useStore.setState((s) => ({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], online: true, settings: { ...s.settings, prefs: { aiEnabled: true, aiProvider: "gemini", aiScope: "file" } } }));
  await openProjectAt(ROOT, 0, { remember: false });
  updateProject(ROOT, (p) => ({ main: "main.typ", active: "intro.typ", tabs: ["intro.typ"], buffers: { ...p.buffers, "intro.typ": intro }, saved: { ...p.saved, "intro.typ": intro }, compile: { ...p.compile, ok: false, diagnostics: missing(intro) } }));
}
beforeEach(() => { (globalThis as { window?: unknown }).window ??= new EventTarget(); installFakeApi({}); forgetModelLimits(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); const c = loadChats(ROOT).current; if (c) stopAi(ROOT, c); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [] }); });

describe("corriger un bug", () => {
  it("étiquette mal écrite (le vrai cas de l'utilisateur) : trouvé sans IA, corrigé au bon endroit, et rien n'est écrit sans accord", async () => {
    await start(INTRO);
    askAi(ROOT, "corrige moi le bug svp  de mon code", { debug: true });
    await answered();
    expect(api.aiChat).not.toHaveBeenCalled();
    expect(api.aiAgentStep).not.toHaveBeenCalled();
    const [e, ...more] = parseEdits(last().content).edits;
    expect(more).toEqual([]);
    expect(e).toMatchObject({ file: "intro.typ", search: ")<fig:plaque_signaletiqu>", replace: ")<fig:plaque_signaletique>" });
    expect(e!.why).toContain("Ligne 1");
    expect(last()).toMatchObject({ checks: [null] });
    expect(getProject(ROOT)!.buffers["intro.typ"]).toBe(INTRO);
  });

  it("erreur dans un AUTRE fichier que celui ouvert : trouvée quand même, et ses lignes ne partent jamais vers l'IA", async () => {
    await start(INTRO);
    updateProject(ROOT, (p) => ({ active: "main.typ", tabs: ["main.typ"], buffers: { "main.typ": '#include "intro.typ"' }, saved: { "main.typ": '#include "intro.typ"' }, compile: p.compile }));
    askAi(ROOT, "Explique simplement chaque erreur de compilation et corrige-la (intro.typ).", { debug: true });
    await answered();
    expect(api.aiChat).not.toHaveBeenCalled();
    expect(parseEdits(last().content).edits[0]).toMatchObject({ file: "intro.typ", replace: ")<fig:plaque_signaletique>" });
    const sent = toSend([...chat().msgs, { role: "user", content: "et ensuite ?" }]);
    expect(sent[1]!.content).toContain("[Modification proposée de « intro.typ »");
    expect(JSON.stringify(sent)).not.toContain("<fig:plaque_signaletiqu>");
  });

  it("pas de correction sûre : l'IA en une seule réponse, avec l'erreur, gardée parce que tout compile", async () => {
    await start("Un début.\n#casse(1)\nUne fin.");
    vi.mocked(api.aiChat).mockResolvedValue("Cette fonction n'existe pas.\n\nPourquoi : elle n'existe pas.\n<<<<<<< intro.typ\n#casse(1)\n=======\n#emph[1]\n>>>>>>>");
    askAi(ROOT, "corrige mon bug", { debug: true });
    await answered();
    expect(vi.mocked(api.aiChat).mock.calls).toHaveLength(1);
    expect(vi.mocked(api.aiChat).mock.calls[0]![0]).toMatchObject({ quick: true, debug: true, scope: "file", problems: expect.stringContaining("unknown variable: casse") });
    expect(api.aiAgentStep).not.toHaveBeenCalled();
    expect(last().checks).toEqual([null]);
  });

  it("cette réponse ne répare pas tout, ou l'IA demande les outils : les étapes prennent la suite", async () => {
    await start("Un début.\n#casse(1)\nUne fin.");
    for (const [i, bad] of ["OUTILS", "Pourquoi : x.\n<<<<<<< intro.typ\nUn début.\n=======\nDébut.\n>>>>>>>"].entries()) {
      vi.mocked(api.aiAgentStep).mockClear();
      vi.mocked(api.aiChat).mockResolvedValue(bad);
      askAi(ROOT, "corrige mon bug", { debug: true });
      await answered(2 * (i + 1));
      expect(api.aiAgentStep).toHaveBeenCalled();
      expect(last().content).toBe("Je ne sais pas.");
    }
  });

  it("le renvoi vers rien n'est jamais supprimé en douce", async () => {
    await start("Voir @fig:inconnue.");
    vi.mocked(api.aiChat).mockResolvedValue("Quelle figure ?");
    askAi(ROOT, "corrige mon bug", { debug: true });
    await answered();
    expect(api.aiChat).toHaveBeenCalled(); // pas de « \@ » proposé par Typhive
  });

  it("une question, ou une autre demande, va toujours à l'IA", () => {
    for (const q of ["corrige mon bug", "corrige moi le bug svp  de mon code", "répare l'erreur", "fix the error", "behebe den Fehler"]) expect(isFixRequest(q, false), q).toBe(true);
    expect(isFixRequest("corrige", true)).toBe(true);
    // Des fautes de langue ne sont pas des erreurs de compilation, même en mode 🐞.
    for (const q of ["corrige les erreurs d'orthographe", "corrige les erreurs de grammaire", "corrige les erreurs de français", "corrige les erreurs d’accord", "corrige mes erreurs de frappe", "fix the spelling errors", "fix the grammar and spelling errors", "korrigiere die Rechtschreibfehler", "behebe die Tippfehler"]) expect([isFixRequest(q, false), isFixRequest(q, true)], q).toEqual([false, false]);
    for (const q of ["corrige les erreurs de compilation", "corrige l'erreur de syntaxe", "fix the compile errors", "behebe die Fehler"]) expect(isFixRequest(q, false), q).toBe(true);
    for (const q of ["corrige l'orthographe", "pourquoi ce bug ?", "ajoute un tableau et corrige l'erreur", "c'est quoi une erreur ?"]) expect(isFixRequest(q, false), q).toBe(false);
  });

  it("blocs de Typhive : toujours applicables, même avec des lignes en double, ajoutées ou au début", () => {
    const cases: [string, string][] = [
      ["a\nx\nb\nx\nc", "a\nx\nb\ny\nc"], ["x\nx\nx", "x\ny\nx"], ["a\nb", "a\nn\nb"], ["a\nb", "#set\na\nb"], ["a\n\nb\n", "a\n\nb\n```\n"], ["a\nb\nc\nd\ne", "A\nb\nc\nd\nE"], ["seul", "autre"],
    ];
    for (const [before, after] of cases) {
      let text = before;
      for (const e of parseEdits(changeBlocks("i.typ", before, after, "x")).edits) { const r = applyEdit(text, e); expect(r.ok, JSON.stringify(before)).toBe(true); if (r.ok) text = r.text; }
      expect(text).toBe(after);
    }
  });
});

describe("l'IA tourne à côté", () => {
  it("pendant qu'elle réfléchit : enregistrer, compiler et créer une version Git marchent", async () => {
    await start("Un texte.");
    let reply: (s: string) => void = () => {};
    vi.mocked(api.aiChat).mockReturnValue(new Promise((ok) => { reply = ok; }));
    askAi(ROOT, "corrige l'orthographe");
    await until(() => vi.mocked(api.aiChat).mock.calls.length === 1, "question envoyée", 3000);
    setBuffer(ROOT, "intro.typ", "Un texte modifié.");
    expect(await saveAll(ROOT)).toBe(true);
    expect(disk.files.get("intro.typ")).toBe("Un texte modifié.");
    const before = vi.mocked(api.compile).mock.calls.length;
    requestCompile(ROOT, true);
    await until(() => vi.mocked(api.compile).mock.calls.length > before, "aperçu refait", 3000);
    setBuffer(ROOT, "intro.typ", "Encore un.");
    await gitCommit(ROOT, "Pendant l'IA", "", [], false);
    expect(vi.mocked(api.gitCommit)).toHaveBeenCalledWith(ROOT, "Pendant l'IA", "");
    expect(disk.files.get("intro.typ")).toBe("Encore un.");
    expect(chat().msgs).toHaveLength(1); // l'IA n'a toujours pas répondu
    reply("Aucune faute.");
    await answered();
    expect(last().content).toContain("Aucune faute");
  });
});

describe("le moteur ne répond pas", () => {
  it("fenêtre de fichiers qui ne s'ouvre pas : c'est dit, et l'appelant continue", async () => {
    await start("x");
    vi.mocked(api.fileDialog).mockRejectedValueOnce(new Error("La fenêtre n'a pas pu s'ouvrir.")).mockResolvedValueOnce(["C:/a.pdf", "C:/b.png"]).mockResolvedValueOnce(["C:/dossier"]).mockResolvedValueOnce(null);
    expect(await open({ multiple: true })).toBeNull();
    expect(useStore.getState().toasts.at(-1)).toMatchObject({ kind: "error", text: "La fenêtre n'a pas pu s'ouvrir." });
    expect(await open({ multiple: true })).toEqual(["C:/a.pdf", "C:/b.png"]);
    expect(await open({ directory: true })).toBe("C:/dossier");
    expect(await save({ defaultPath: "x.zip" })).toBeNull();
    expect(vi.mocked(api.fileDialog).mock.calls.map(([a]) => a.mode)).toEqual(["open", "open", "folder", "save"]);
  });

  it("bouton Accueil : on peut partir quand même, après un avertissement", async () => {
    await start("x");
    setBuffer(ROOT, "intro.typ", "texte pas enregistré");
    vi.mocked(api.writeText).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.gitStatus).mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers();
    const gone = leaveProjectDetailed(ROOT, true);
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS - 100);
    expect(useStore.getState().modal).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect((await answerModal(true)).title).toBe("Fichiers non enregistrés"); // déjà ouverte : pas d'attente
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT_MS + 200);
    vi.useRealTimers();
    expect(await gone).toBe("answered");
  });
});
