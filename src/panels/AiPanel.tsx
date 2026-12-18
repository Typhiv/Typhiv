import { useEffect, useMemo, useRef, useState } from "react";
import { api, errMsg, type AiRequest } from "../api";
import { openExternal, openFile, refreshTree, removeEntries, reportAiAnswer, setBuffer, setPref } from "../actions";
import { currentLang } from "../i18n";
import { findInstructions, starterQuestion, type Starter, INSTRUCTIONS_FILE, isInstructionsFile, addMsg, aiConfig, deleteChat, dropLastError, loadChats, setUndo, contextTokens, isReadable, pickedFiles, scopeOf, withPicked, type Scope, mentionedFiles, pickModel, isHello, isQuickText, isFixRequest, wantsEdit, otherModel, siblingModel, needsTools, seconds, loadDraft, newChat, sendsOnKey, renameChat, saveChats, saveDraft, setEditState, setStorageAlert, splitCode, toSend, earlierFiles, asksPast, withProjectProvider, type AiChats, type AiMsg } from "../lib/ai";
import { addReviews, decide, dropReviews, hasReview, mayAccept, parseKey, reviewKey, setAcceptGuard, setDecider, type Review } from "../lib/ai-review";
import { onlyCompiling, trialChecks, type EditCheck } from "../lib/ai-check";
import { asksLeave, isRealAnswer, imagesRefused, runAgent, toolsRefused, withoutImages } from "../lib/ai-agent";
import { makeTools, withProposal } from "../lib/ai-tools";
import { loadRefs } from "../actions/editing";
import { isReadOnly } from "../lib/readonly";
import { makeUndo, undoPlace } from "../lib/ai-undo";
import { compileTarget } from "../actions/compile";
import { t } from "../i18n";
import { aboutLatex, latexAdvice, latexInReply, latexQuestion } from "../lib/latex-check";
import { addLive, addStep, newFlow, nextCall, onAiLive, shown, type AiLiveEvent, type LiveFlow } from "../lib/ai-live";
import { upsideDown, applyEdit, correctEdits, editLines, editStat, fixQuestion, matchPath, parseEdits, placeEdit, removeEdits, samePath, CUT_MARK, takeCut, showAt, usefulText, type AiEdit, type EditFix, type EditState, type FailedEdit } from "../lib/ai-edits";
import { editors, previews } from "../lib/bridge";
import { renderMarkdown } from "../lib/markdown";
import { askConfirm, askText, getProject, type Project, toast, updateProject, useStore } from "../store";
import { Btn, cx } from "../components/ui";
import { open as openDialog } from "../lib/dialog";
import { race, RELAY, type Race } from "../lib/ai-relay";
import { localRepair } from "../actions/fixes";
import { PresetSettings } from "../components/AiSettings";
import { ServiceBadge, ServiceList } from "../components/AiServices";


const INSTRUCTIONS_TEMPLATE = "# Consignes pour l'assistant IA\n\nÉcrivez ici, en tirets, ce que l'IA doit toujours respecter dans ce projet.\n\n<!-- Les lignes entre ces deux marques sont des exemples : l'IA ne les lit pas. Recopiez au-dessus ou en dessous celles qui vous servent.\n- Le document est en français, ton formel.\n- Citer les sources avec @clé (fichier bibliography.bib).\n- Ne pas modifier metadata.typ.\n- Pour tout nouveau texte, imiter le style de main/01-intro.typ (titres, figures, tableaux, ton).\n-->\n\n\n<!-- L'IA suit déjà le style du projet (langue, titres, fonctions, réglages) : ce fichier sert à préciser ce qu'elle ne peut pas deviner. Il peut être rangé dans n'importe quel dossier. -->\n";
/** Sites où coller la demande (versions web gratuites). */
const SITES: [string, string][] = [
  ["ChatGPT", "https://chatgpt.com"], ["Gemini", "https://gemini.google.com"], ["Claude", "https://claude.ai"], ["Copilot", "https://copilot.microsoft.com"],
  ["Le Chat", "https://chat.mistral.ai"], ["Grok", "https://grok.com"], ["DeepSeek", "https://chat.deepseek.com"],
];

// Questions en cours (par discussion) : la réponse est rangée même si le panneau a été fermé entre-temps.
const pending = new Set<string>();
const EVENT = "typhive-ai-chats";
const changed = () => window.dispatchEvent(new Event(EVENT));

setStorageAlert(() => toast("error", "Plus de place pour enregistrer les discussions avec l'IA : celle-ci reste visible, mais sera perdue à la fermeture de Typhiv. Supprimez d'anciennes discussions pour la garder."));

/**
 * Enregistre les discussions après en avoir créé ou supprimé. Une discussion qui disparaît emporte avec elle sa réponse en cours et ses
 * modifications en attente dans l'éditeur.
 */
export function storeChats(root: string, data: AiChats) {
  const gone = loadChats(root).chats.map((c) => c.id).filter((id) => !data.chats.some((c) => c.id === id));
  gone.forEach(cancel);
  saveChats(root, data);
  if (gone.length) dropReviews(root, gone);
}

// Décision prise dans l'éditeur ou le panneau (Accepter, Refuser, introuvable) : rangée dans le message de l'IA.
setDecider((root, key, state) => {
  const k = parseKey(key);
  if (!k) return;
  const data = loadChats(root);
  const msg = data.chats.find((c) => c.id === k.chatId)?.msgs[k.msg];
  if (!msg || msg.error) return;
  saveChats(root, setEditState(data, k.chatId, k.msg, k.edit, state, parseEdits(msg.content).edits.length));
  changed();
});

// Accepter une modification qui casse la compilation d'essai : on demande d'abord (panneau comme éditeur).
setAcceptGuard(async (root, key) => {
  const k = parseKey(key);
  const err = k ? loadChats(root).chats.find((c) => c.id === k.chatId)?.msgs[k.msg]?.checks?.[k.edit] : undefined;
  const go = typeof err !== "string" || await askConfirm({
    title: "Le document ne compilera plus",
    message: t("La compilation d'essai a échoué avec cette modification :\n{err}\n\nL'accepter quand même ?", { err }),
    confirm: "Accepter quand même",
    danger: true,
  });
  if (go && k) await noteUndo(root, k).catch(() => {});
  return go;
});

/** Texte actuel d'un fichier : celui de l'éditeur ou non enregistré, sinon celui du disque (null : il n'existe pas). */
async function currentText(root: string, file: string): Promise<string | null> {
  const p = getProject(root);
  if (!p?.tree.some((x) => x.path === file && !x.is_dir)) return null;
  return p.buffers[file] ?? await api.readText(root, file);
}

/** Juste avant d'appliquer une modification : note de quoi l'annuler plus tard. */
async function noteUndo(root: string, k: { chatId: string; msg: number; edit: number }) {
  const m = loadChats(root).chats.find((c) => c.id === k.chatId)?.msgs[k.msg];
  const e = m ? editsOf(root, m.content).edits[k.edit] : undefined;
  if (!e) return;
  const undo = makeUndo(await currentText(root, e.file), e);
  saveChats(root, setUndo(loadChats(root), k.chatId, k.msg, k.edit, undo));
}

/**
 * Annule des modifications acceptées, la dernière d'abord. Un fichier créé par l'IA (et pas retouché depuis) va à la corbeille.
 * Une modification dont l'endroit a trop changé est laissée telle quelle, et c'est dit. Renvoie le nombre d'annulations.
 */
export async function undoAccepted(root: string, chatId: string, index: number, ids: number[]): Promise<number> {
  const m = loadChats(root).chats.find((c) => c.id === chatId)?.msgs[index];
  if (!m) return 0;
  const edits = editsOf(root, m.content).edits;
  let left = [...ids].reverse().filter((i) => edits[i]);
  let done = 0;
  // Plusieurs passages : annuler l'une peut rendre reconnaissable l'endroit d'une autre, juste à côté.
  for (let again = true; again && left.length;) {
    again = false;
    const failed: number[] = [];
    for (const i of left) {
      const e = edits[i]!;
      const u = m.undo?.[i] ?? { old: e.search, neu: e.replace, pre: "", post: "" };
      const text = await currentText(root, e.file).catch(() => null);
      let ok = false;
      if (text !== null && u.created) ok = text === u.neu && (await removeEntries(root, [e.file])).length === 1;
      else if (text !== null) {
        const at = undoPlace(text, u);
        if (at) { await writeRange(root, e.file, text, at); ok = true; }
      }
      if (ok) { done++; again = true; decide(root, reviewKey(chatId, index, i), "undone"); } else failed.push(i);
    }
    left = failed;
  }
  if (done) toast("success", done === 1 ? "1 modification annulée : l'ancien texte est revenu." : t("{n} modifications annulées : l'ancien texte est revenu.", { n: String(done) }));
  if (left.length) toast("info", t("Pas annulées : {n}. Le texte a changé à cet endroit depuis (ou a déjà été remis) : rien n'a été touché.", { n: String(left.length) }));
  return done;
}

/** Modifications d'un message ; un chemin de fichier mal deviné par l'IA est remplacé par le fichier du projet qui lui correspond. */
function editsOf(root: string, content: string): { text: string; edits: AiEdit[] } {
  const parsed = parseEdits(content);
  const files = (getProject(root)?.tree ?? []).filter((x) => !x.is_dir).map((x) => x.path);
  return { text: parsed.text, edits: parsed.edits.map((e) => ({ ...e, file: e.search.trim() ? matchPath(e.file, files) : samePath(e.file, files) })) };
}

/** Met en relecture dans l'éditeur les modifications encore en attente d'un message de l'IA. Renvoie le 1er fichier concerné. */
function reviewMessage(root: string, chatId: string, index: number, m: AiMsg): string | null {
  if (m.role !== "assistant" || m.error) return null;
  const edits = editsOf(root, m.content).edits;
  const tree = getProject(root)?.tree ?? [];
  const list: Review[] = [];
  edits.forEach((e, i) => {
    if ((m.edits?.[i] ?? "todo") !== "todo") return;
    if (!tree.some((x) => x.path === e.file && !x.is_dir)) return; // création de fichier : seulement dans le panneau
    list.push({ key: reviewKey(chatId, index, i), file: e.file, search: e.search, replace: e.replace, count: edits.length });
  });
  addReviews(root, list);
  return list[0]?.file ?? null;
}

/** Ouvre le fichier d'une modification et fait défiler jusqu'à elle. */
async function reveal(root: string, file: string, key: string) {
  await openFile(root, file);
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 60));
    if (getProject(root)?.active === file && editors[root]?.aiReveal(key)) return;
  }
}

/**
 * Clic sur une modification dans le panneau : ouvre son fichier à l'endroit voulu. En attente de relecture : on la montre
 * dans le code (rouge / vert) ; déjà décidée : le curseur va au passage (nouveau si acceptée, ancien sinon).
 */
async function showEdit(root: string, e: AiEdit, key: string, state: EditState) {
  if (!getProject(root)?.tree.some((x) => x.path === e.file && !x.is_dir)) {
    toast("info", t("Le fichier « {file} » n'existe pas (encore) dans le projet.", { file: e.file }));
    return;
  }
  if (state === "todo" && hasReview(root, key)) { await reveal(root, e.file, key); return; }
  await openFile(root, e.file);
  for (let i = 0; i < 10; i++) {
    const h = editors[root];
    if (getProject(root)?.active === e.file && h && h.getText() === getProject(root)?.buffers[e.file]) {
      const at = showAt(h.getText(), e, state === "ok");
      if (at !== null) h.goToOffset(at);
      else if (state === "missing" || state === "ambiguous") toast("info", "Le passage cité par l'IA n'est pas dans ce fichier : il est ouvert, mais sans endroit précis à montrer.");
      h.focus();
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
}

/** Erreurs de compilation actuelles, en texte, pour l'IA. */
function problemsText(p: Project | undefined): string | null {
  const ds = p?.compile.diagnostics ?? [];
  const errs = [...ds.filter((d) => d.severity === "error").slice(0, 15), ...ds.filter((d) => d.severity === "warning").slice(0, 5)];
  if (!errs.length) return null;
  return errs.map((d) => `${d.severity === "error" ? "erreur" : "avertissement"} ${d.file ?? p?.main ?? "?"}:${d.line}:${d.column} : ${d.message}${d.hints.length ? " (" + d.hints.join(" ; ") + ")" : ""}`).join("\n");
}

/** Fichiers texte du projet. */
const projectFiles = (root: string) => (getProject(root)?.tree ?? []).filter((x) => !x.is_dir).map((x) => x.path);

function buildReq(root: string, scope: Scope, messages: { role: string; content: string; files?: string[] }[], model?: string, debug = false): AiRequest {
  const prefs = useStore.getState().settings.prefs;
  const cfg = aiConfig(prefs, root);
  const p = getProject(root);
  const unsaved = p ? Object.fromEntries(Object.entries(p.buffers).filter(([k, v]) => p.saved[k] !== v)) : {};
  let line: number | null = null;
  try { line = p?.active ? editors[root]?.cursor().line ?? null : null; } catch { /* éditeur pas prêt */ }
  const kind = cfg.preset.kind === "web" ? "openai" : cfg.preset.kind;
  const all = projectFiles(root);
  const cited = mentionedFiles([...messages].reverse().find((m) => m.role === "user")?.content ?? "", all);
  // Onglets ouverts ou fichiers cochés : seulement ceux-là (et ceux cités dans la question), même pas le fichier ouvert s'il n'est pas coché.
  const chosen = scope === "tabs" ? (p?.tabs ?? []).filter((f) => isReadable(f) && all.includes(f)) : scope === "picked" ? pickedFiles(prefs, root, all) : null;
  return {
    provider: cfg.preset.id, kind, base: cfg.base || null, model: model ?? cfg.model, lang: currentLang(),
    // Fichiers cités dans la dernière question (« modifie dans conclusion.typ ») : joints même si l'IA ne lit que le fichier ouvert.
    mentioned: scope === "none" ? [] : [...new Set([...cited, ...(chosen ?? [])])],
    onlyListed: chosen !== null,
    scope: chosen !== null ? "file" : scope as "none" | "file" | "project", rootPath: scope === "none" ? null : root, main: p?.main ?? null, active: p?.active ?? null, line, unsaved, messages,
    problems: problemsText(p),
    compiles: !!p && !!p.main && p.compile.done && p.compile.ok && !p.compile.busy && !p.compile.diagnostics.some((d) => d.severity === "error"),
    debug,
  };
}

const DRAFT_EVENT = "typhive-ai-draft";

/**
 * Question posée depuis ailleurs que le panneau (une erreur, un passage sélectionné) : ouvre l'assistant et l'envoie
 * (en mode copier-coller, ou avec `send: false`, la question est seulement préparée dans la zone de texte).
 */
export function askAi(root: string, question: string, opts: { debug?: boolean; send?: boolean } = {}): boolean {
  const s = useStore.getState();
  const prefs = s.settings.prefs;
  if (prefs["aiEnabled"] !== true) { toast("info", "L'assistant IA est désactivé : activez-le dans Réglages → Assistant IA."); return false; }
  useStore.setState({ panel: "ai", sidebarOpen: true });
  const cfg = aiConfig(prefs, root);
  if (cfg.preset.kind === "web" || opts.send === false) {
    saveDraft(root, question);
    window.dispatchEvent(new Event(DRAFT_EVENT));
    return true;
  }
  if (!s.online && !cfg.preset.offline) { toast("info", "Vous êtes hors ligne : ce service d'IA a besoin d'internet. (Ollama et LM Studio, eux, fonctionnent hors ligne.)"); return false; }
  let data = loadChats(root);
  if (!data.current) { data = newChat(data); storeChats(root, data); }
  if (pending.has(data.current!)) { toast("info", "L'IA répond déjà dans cette discussion : attendez sa réponse."); return false; }
  void ask(root, data.current!, question, scopeOf(prefs), [], opts.debug ?? prefs["aiDebug"] === true);
  return true;
}

/** Numéro de la question en cours de chaque discussion (pour « Arrêter », et pour ignorer une réponse arrêtée). */
const running = new Map<string, string>();
let questionNo = 0;

/** Coupe la réponse en cours d'une discussion (false : il n'y en avait pas). */
function cancel(chatId: string): boolean {
  const id = running.get(chatId);
  if (!id) return false;
  running.delete(chatId);
  pending.delete(chatId);
  live.get(chatId)?.access?.answer(false);
  for (const call of new Set([id, ...(live.get(chatId)?.calls.keys() ?? [])])) void api.aiStop(call).catch(() => {});
  return true;
}

/** « Arrêter » : coupe la réponse en cours ; on peut aussitôt poser une autre question. */
export function stopAi(root: string, chatId: string) {
  if (!cancel(chatId)) return;
  saveChats(root, addMsg(loadChats(root), chatId, { role: "assistant", content: "Réponse arrêtée.", error: true, stopped: true }));
  changed();
}

/** Réponse en cours (par discussion) : depuis quand, étapes faites (« Lit « intro.typ » »…), et l'IA réfléchit-elle en ce moment ? */
interface Live { flow: LiveFlow; /** Les deux modèles du service qui peuvent répondre à cette question. */ pair?: [string, string | null]; /** Appel en cours (lib/ai-relay.ts). */ race?: Pick<Race<unknown>, "heard" | "now">; /** Autre modèle, s'il n'est pas encore lancé ; et celui qui essaie en même temps. */ other?: string | null; both?: string | null; /** Numéros des appels en cours, pour « Arrêter ». */ calls: Map<string, true>; count: number; /** Accès demandé par l'IA, en attente du clic de l'utilisateur. */ access?: { what: string; answer: (yes: boolean) => void }; since: number; steps: string[]; stepMs: number[]; thinkMs: number; thinkingSince: number | null }
const live = new Map<string, Live>();
/** Morceau de réponse reçu du moteur : ajouté à la discussion qui l'attend (une réponse arrêtée est ignorée). */
export function heard(e: AiLiveEvent) {
  for (const [chatId, id] of running) if (id === e.id.split("~")[0]) {
    const l = live.get(chatId);
    if (!l) continue;
    // Deux modèles en même temps : le premier qui écrit est gardé, l'autre n'est plus affiché.
    if (e.kind === "start" ? !l.both : l.race?.heard(e.id) !== false) addLive(l.flow, e);
  }
}
/** Bouton « Essayer l'autre modèle » : il part tout de suite, et le premier des deux qui répond est gardé. */
function swapModel(l: Live) {
  l.race?.now();
  changed();
}
/**
 * Appelle l'IA. Si le modèle tarde (service gratuit), échoue parce qu'il est surchargé, ou si l'utilisateur le demande, l'autre
 * modèle du même service essaie aussi ; le premier qui répond est gardé. `use` : le modèle qui sert à partir de là.
 * `early` : false quand une longue réflexion est normale.
 */
async function withOther<T>(l: Live, root: string, requestId: string, alive: () => boolean, model: string, use: (m: string) => void, call: (model: string, id: string) => Promise<T>, early = true): Promise<T> {
  const { preset } = aiConfig(useStore.getState().settings.prefs, root);
  if (!l.pair?.includes(model)) l.pair = [model, siblingModel(preset, model)];
  const other = l.pair[0] === model ? l.pair[1] : l.pair[0];
  return thinking(l, async () => {
    for (let n = 0; ; n++) {
      l.other = other;
      l.both = null;
      const r = race<T>({
        model, other, alive, early: early && preset.group === "free",
        newId: () => (l.count++ ? `${requestId}~${l.count}` : requestId),
        call: (m, id) => { l.calls.set(id, true); return call(m, id).finally(() => l.calls.delete(id)); },
        stop: (id) => void api.aiStop(id).catch(() => {}),
        helps: (e) => otherModel(preset, model, errMsg(e)) !== null,
        onBoth: () => { l.both = other; l.other = null; changed(); },
      });
      l.race = r;
      try {
        const got = await r.result;
        if (got.model !== model) {
          did(l, t("{model} ne répondait pas : l'autre modèle prend le relais", { model }));
          use(got.model);
        }
        return got.value;
      } catch (e) {
        // Tout le monde est surchargé : souvent quelques secondes seulement.
        const pause = RELAY.pauses[n];
        if (pause === undefined || !/HTTP 5\d\d /.test(errMsg(e)) || !alive()) throw e;
        did(l, t("Service surchargé : nouvel essai"));
        changed();
        await new Promise((ok) => setTimeout(ok, pause));
        if (!alive()) throw e;
      } finally { l.race = undefined; l.both = null; l.other = null; }
    }
  });
}
/** L'IA demande un accès : elle attend le clic de l'utilisateur (« Arrêter » vaut un refus). */
function askAccess(l: Live, what: string): Promise<boolean> {
  return new Promise((ok) => {
    l.access = { what, answer: (yes) => { l.access = undefined; ok(yes); changed(); } };
    toast("info", t("L'IA demande l'autorisation de {what} : répondez dans le panneau de l'IA.", { what }));
    changed();
  });
}
/** Étape faite, notée dans la réponse et dans l'affichage en direct. */
function did(l: Live, label: string) {
  l.steps.push(label);
  l.stepMs.push(Date.now() - l.since);
  addStep(l.flow, label);
}
/** Compte le temps passé à attendre l'IA (le reste est du travail de Typhiv : lire, compiler). */
async function thinking<T>(l: Live, call: () => Promise<T>): Promise<T> {
  const at = Date.now();
  l.thinkingSince = at;
  nextCall(l.flow);
  changed();
  try { return await call(); } finally {
    l.thinkMs += Date.now() - at;
    l.thinkingSince = null;
    changed();
  }
}
/** Modèles qui ne savent pas utiliser les outils, ou pas voir les images (retenu jusqu'à la fermeture de Typhiv). */
const noTools = new Set<string>();
const noImages = new Set<string>();
/** Pour les tests. */
export const forgetModelLimits = () => { noTools.clear(); noImages.clear(); };

/**
 * Réponse où l'IA consulte le projet elle-même (lib/ai-agent.ts). null : ce modèle refuse les outils, on pose la question
 * de la façon simple.
 */
async function agentReply(root: string, chatId: string, requestId: string, scope: Scope, base: AiRequest, l: Live, used: (model: string) => void): Promise<{ msg: AiMsg; redo: number } | null> {
  base = { ...base }; // le modèle peut changer en route (`withOther`)
  const p = getProject(root);
  const modelId = `${base.provider}/${base.model}`;
  if (!p || noTools.has(modelId)) return null;
  const files = projectFiles(root);
  const cited = mentionedFiles(base.messages.at(-1)?.content ?? "", files);
  const active = p.active && isReadable(p.active) ? [p.active] : [];
  const readable = scope === "project" ? files.filter(isReadable)
    : [...new Set([...(base.onlyListed ? [] : active), ...(base.mentioned ?? [])])].filter((f) => files.includes(f) && isReadable(f));
  // Donnés tout de suite : le fichier ouvert, ceux cités, et les fichiers choisis s'ils sont peu nombreux. Les autres sont
  // lus par l'IA si elle en a besoin : c'est ce qui évite d'envoyer tout le projet à chaque question.
  const main = compileTarget(p) ?? p.main;
  const disk = new Map<string, Promise<string | null>>();
  const read = async (f: string) => {
    const open = getProject(root)?.buffers[f];
    if (open !== undefined) return open;
    if (!disk.has(f)) disk.set(f, api.readText(root, f).catch(() => null));
    return disk.get(f)!;
  };
  const small = async () => readable.length <= 12 && (await Promise.all(readable.map(read))).reduce((n, x) => n + (x?.length ?? 0), 0) <= JOIN_CHARS;
  const joined = scope !== "project" && (readable.length <= 3 || await small()) ? readable : [...new Set([...cited, ...active])].filter((f) => readable.includes(f));
  const { tools, proposal, left } = makeTools({
    root, main, files, readable, unsaved: base.unsaved, readOnly: isReadOnly(root), read, t,
    ask: (what) => (running.get(chatId) === requestId ? askAccess(l, what) : Promise.resolve(false)),
    pastAllowed: base.messages.some((m) => m.role === "user" && asksPast(m.content.split("```")[0]!)),
    versions: (f) => api.gitLog(root, 40, f), fileAt: (v, f) => api.gitFileAt(root, v, f),
    compile: api.checkCompile, pageImage: api.pageImage, docs: api.typstDocs, guide: api.typstGuide,
    refs: () => loadRefs(root), outline: () => (p.main ? api.outlineDocument(root, p.main, base.unsaved) : Promise.resolve([])),
  });
  const wanted = !isReadOnly(root) && wantsEdit(base.messages.at(-1)?.content ?? "");
  // `redo` : corrections encore permises (celles faites par l'IA pendant ses étapes comptent).
  const finish = (text: string, tokens = 0): { msg: AiMsg; redo: number } => {
    const done = proposal();
    const content = withProposal(done ? parseEdits(text).text : text, done, t("Voici ce que je propose :"));
    return { redo: done ? left() : SLOW_REDO, msg: { role: "assistant", content, ...(done?.fixes.length ? { fixes: done.fixes } : {}), ...(tokens ? { tokens } : {}) } };
  };
  try {
    const system = await api.aiAgentSystem({ ...base, scope: "project", mentioned: joined, onlyListed: false, readable, messages: [] });
    const r = await runAgent({
      tools,
      messages: base.messages.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content, ...(m.files ? { files: m.files } : {}) })),
      cancelled: () => running.get(chatId) !== requestId,
      proposed: () => !!proposal(),
      wanted,
      onStep: (label) => { did(l, label); changed(); },
      call: async (messages, specs, deep) => {
        const send = (m: typeof messages) => withOther(l, root, requestId, () => running.get(chatId) === requestId && !proposal(), base.model, (x) => { base.model = x; used(x); },
          (model, id) => api.aiAgentStep({ provider: base.provider, kind: base.kind, base: base.base, model, system, messages: m, tools: specs, requestId: id, deep }), !deep);
        if (noImages.has(modelId)) return send(withoutImages(messages));
        try { return await send(messages); } catch (e) {
          if (!messages.some((m) => m.images?.length) || !imagesRefused(errMsg(e))) throw e;
          noImages.add(modelId);
          return send(withoutImages(messages));
        }
      },
    });
    if (r.end === "stalled" && !proposal()) return { redo: 0, msg: { role: "assistant", content: t("L'IA n'a pas réussi à terminer sa réponse. Réessayez en demandant une chose à la fois, ou choisissez un autre modèle."), error: true } };
    const reply = finish(r.text, r.tokens);
    if (r.cut) reply.msg.cut = true;
    // Pas de proposition par l'outil : l'IA a peut-être écrit des blocs à l'ancienne dans son texte.
    if (proposal()) return reply;
    const msg: AiMsg = { ...reply.msg, ...(await corrected(root, r.cut ? r.text + CUT_MARK : r.text)) };
    return { redo: SLOW_REDO, msg: wanted && (!isRealAnswer(r.text) || asksLeave(r.text)) && !parseEdits(msg.content).edits.length ? { ...msg, nothing: true } : msg };
  } catch (e) {
    const message = errMsg(e);
    // Des modifications étaient prêtes : elles ne sont pas perdues parce que la dernière étape a échoué.
    if (proposal()) return finish(t("La fin de la réponse n'est pas arrivée ({err}), mais voici les modifications déjà prêtes.", { err: message.split("\n")[0]! }));
    const { refused, known } = toolsRefused(message);
    if (!refused) throw e;
    if (known) noTools.add(modelId);
    return null;
  }
}

/** Fichiers choisis donnés d'un coup à l'IA jusqu'à cette taille (lettres) : chaque fichier lu à part lui coûte une attente de plus. */
const JOIN_CHARS = 40_000;
/** Proposition qui ne compile pas : combien de fois l'IA la refait avant qu'on y renonce (demande courte ; les autres). */
const QUICK_REDO = 1, SLOW_REDO = 3;
/** Messages envoyés à une IA de l'ordinateur (Ollama) : sa mémoire est petite. Les autres reçoivent toute la discussion (`SENT_MSGS`). */
const LOCAL_MSGS = 20;
/** Les derniers messages, en commençant par une question (les services le demandent). */
const lastOf = <T extends { role: string }>(msgs: T[], n: number) => { const l = msgs.slice(-n); while (l.length > 1 && l[0]!.role === "assistant") l.shift(); return l; };

/** Pose une question (ou, si `question` est null, renvoie la dernière) ; la réponse est ajoutée à la discussion. */
async function ask(root: string, chatId: string, question: string | null, scope: Scope, files: string[] = [], debug = useStore.getState().settings.prefs["aiDebug"] === true) {
  let data = loadChats(root);
  if (question !== null) data = addMsg(data, chatId, { role: "user", content: question, ...(files.length ? { files } : {}) });
  saveChats(root, data);
  const requestId = `${chatId}-${Date.now()}-${++questionNo}`;
  running.set(chatId, requestId);
  pending.add(chatId);
  onAiLive(heard);
  const l: Live = { flow: newFlow(), calls: new Map(), count: 0, since: Date.now(), steps: [], stepMs: [], thinkMs: 0, thinkingSince: Date.now() };
  live.set(chatId, l);
  changed();
  let reply: AiMsg;
  // « corrige mon bug » : Typhiv essaie d'abord lui-même, aussitôt et sans rien envoyer.
  if (question !== null && !files.length && isFixRequest(question, debug) && scope !== "none") {
    // Tout le projet, même si l'IA ne lit que le fichier ouvert : cette recherche reste sur l'ordinateur.
    const blocks = await localRepair(root).catch(() => null);
    if (running.get(chatId) !== requestId) return;
    if (blocks) {
      const ms = Date.now() - l.since;
      live.delete(chatId);
      running.delete(chatId);
      pending.delete(chatId);
      const n = parseEdits(blocks).edits.length;
      void api.logEvent("PERF", `Correction sans IA : ${n} modification(s) en ${ms} ms`);
      addReply(root, chatId, { role: "assistant", local: true, content: `${t("Trouvé par Typhiv, sans IA. Avec cette correction, le document compile.")}\n\n${blocks}`, checks: Array(n).fill(null) as null[] });
      return;
    }
  }
  try {
    let msgs = toSend(data.chats.find((c) => c.id === chatId)?.msgs ?? []);
    if (aiConfig(useStore.getState().settings.prefs, root).preset.kind === "ollama") msgs = lastOf(msgs, LOCAL_MSGS);
    const lastQ = msgs.at(-1);
    const prefs = useStore.getState().settings.prefs;
    // Question simple : modèle léger du service (moins de quota et de jetons) ; modifier, créer, lire un PDF : modèle normal.
    const model = pickModel(aiConfig(prefs, root), lastQ?.content ?? "", { auto: prefs["aiAutoModel"] !== false, files: (lastQ?.files?.length ?? 0) + earlierFiles(data.chats.find((c) => c.id === chatId)?.msgs ?? [], lastQ?.files).length, debug });
    let used = model;
    let said: Awaited<ReturnType<typeof corrected>> | null = null;
    let redo = SLOW_REDO;
    // Corriger, reformuler, traduire un texte : une seule réponse avec le fichier ouvert, au lieu de plusieurs étapes.
    // Un simple « bonjour » ou « essai » : une réponse, sans rien lire du projet.
    const hello = !lastQ?.files?.length && isHello(lastQ?.content ?? "");
    const several = scope === "project" && projectFiles(root).filter((f) => /\.typ$/i.test(f)).length > 1;
    if (hello || isQuickText(lastQ?.content ?? "", { files: lastQ?.files?.length ?? 0, debug, several })) {
      const light = pickModel(aiConfig(prefs, root), "", { auto: false, files: 0, quick: true });
      const quick = (m: { role: string; content: string }[]) => withOther(l, root, requestId, () => running.get(chatId) === requestId, used, (x) => { used = x; },
        (model, id) => api.aiChat({ ...buildReq(root, hello ? "none" : scope === "project" ? "file" : scope, m, model), whole: scope === "project", quick: true, requestId: id }));
      const sent = hello ? lastOf(msgs, 1) : msgs;
      used = light;
      const text = await quick(sent);
      if (running.get(chatId) !== requestId) return;
      if (needsTools(text)) used = model;
      else {
        said = await corrected(root, text);
        redo = QUICK_REDO;
        // Textes peut-être à l'envers : seule l'IA sait ce qu'elle voulait dire.
        const lost = [...unplaced(root, said.content), ...(said.unsure ?? [])].sort((a, b) => a.index - b.index);
        // Passage introuvable : l'IA le refait une fois avant qu'on affiche quoi que ce soit.
        if (lost.length) {
          did(l, t("Un passage était mal recopié : l'IA le refait"));
          const again = await quick([...sent.slice(-1), { role: "assistant", content: said.content }, { role: "user", content: fixQuestion(lost) }]).catch(() => "");
          if (running.get(chatId) !== requestId) return;
          const next = again ? await corrected(root, again) : null;
          if (next && !unplaced(root, next.content).length && !next.unsure) said = merged(said, lost.map((x) => x.index), next);
        }
      }
    }
    // Débogage : une seule réponse avec l'erreur et le code autour suffit presque toujours. Les étapes, seulement sinon.
    if (!said && debug && !lastQ?.files?.length && scope !== "none" && problemsText(getProject(root))?.includes("erreur ")) {
      const req = buildReq(root, scope === "project" ? "file" : scope, lastOf(msgs, 1), model, true);
      const broken = scope === "project" ? [...new Set((getProject(root)?.compile.diagnostics ?? []).filter((d) => d.severity === "error" && d.file && isReadable(d.file)).map((d) => d.file!))].slice(0, 3) : [];
      const text = await thinking(l, () => api.aiChat({ ...req, whole: scope === "project", mentioned: [...new Set([...(req.mentioned ?? []), ...broken])], quick: true, requestId }));
      if (running.get(chatId) !== requestId) return;
      const first = needsTools(text) ? null : await corrected(root, text);
      if (first && !first.unsure && parseEdits(first.content).edits.length && !unplaced(root, first.content).length) {
        const checks = await trialOf(root, first.content, []);
        // Gardée seulement si le document compile vraiment avec elle.
        if (checks?.length && checks.every((c) => c === null)) said = { ...first, checks };
      }
      if (running.get(chatId) !== requestId) return;
    }
    if (!said) {
      const before = earlierFiles(data.chats.find((c) => c.id === chatId)?.msgs ?? [], lastQ?.files);
      const left = before.length ? await api.aiFilesLeft(before).catch(() => []) : [];
      if (left.length && lastQ) {
        const names = left.map((f) => f.split(/[\\/]/).pop()).join(", ");
        msgs = [...msgs.slice(0, -1), { ...lastQ, content: `${lastQ.content}\n[Pièce(s) jointe(s) aux questions d'avant, redonnée(s) ici : ${names}]`, files: [...left, ...(lastQ.files ?? [])] }];
        did(l, t("Relit « {file} »", { file: names }));
      }
      const req = buildReq(root, scope, msgs, model, debug);
      const r = prefs["aiAgent"] !== false && scope !== "none" ? await agentReply(root, chatId, requestId, scope, req, l, (m) => { used = m; }) : null;
      if (running.get(chatId) !== requestId) return;
      if (r) { said = r.msg; redo = r.redo; }
      said ??= await corrected(root, await withOther(l, root, requestId, () => running.get(chatId) === requestId, used, (m) => { used = m; }, (m, id) => api.aiChat({ ...req, model: m, requestId: id }), !debug));
    }
    // Elle a répondu comme si le projet était en LaTeX : ses conseils sont faux. Refaite une fois avant d'être montrée.
    if (!said.error && !aboutLatex(lastQ?.content ?? "")) {
      const now = said;
      const bits = (m: AiMsg) => { const { text, edits } = editsOf(root, m.content); return latexAdvice(edits, splitCode(text), known); };
      let known: string[] = [];
      if (bits(now).length) known = (await api.projectFunctions(root, {}).catch(() => [])).map((f) => f.name);
      const bad = bits(now);
      if (bad.length && running.get(chatId) === requestId) {
        did(l, t("L'IA s'est trompée de langage (LaTeX au lieu de Typst) : elle corrige sa réponse"));
        const req = buildReq(root, scope, msgs, used, debug);
        const had = editsOf(root, now.content).edits;
        const again = [...msgs.slice(-1), { role: "assistant", content: now.content }, { role: "user", content: `${latexQuestion(bad)}\nCe projet est en Typst, pas en LaTeX. Donne de nouveau ta réponse complète à l'utilisateur, corrigée, sans parler de cette erreur : retire tout conseil qui n'a de sens qu'en LaTeX.` }];
        const text = await withOther(l, root, requestId, () => running.get(chatId) === requestId, used, (x) => { used = x; }, (model, id) => api.aiChat({ ...req, model, messages: again, whole: scope === "project", scope: scope === "project" ? "file" : req.scope, mentioned: [...new Set([...(req.mentioned ?? []), ...(scope === "project" ? had.map((e) => e.file).filter((f) => isReadable(f)) : [])])], requestId: id })).catch(() => "");
        if (running.get(chatId) !== requestId) return;
        const next = text && !needsTools(text) ? await corrected(root, text) : null;
        // Gardée seulement si elle est vraiment meilleure, sans perdre les modifications proposées.
        if (next && bits(next).length < bad.length && (!had.length || editsOf(root, next.content).edits.length)) said = { ...next, ...(now.tokens ? { tokens: now.tokens } : {}) };
      }
    }
    // Toujours pas clair : le texte proposé est déjà dans le fichier, il n'y a donc rien à changer.
    if (said.unsure) {
      const { unsure, ...rest } = said;
      said = { ...without(rest, unsure.map((x) => x.index)), useless: (rest.useless ?? 0) + unsure.length };
    }
    // Une proposition doit compiler : sinon l'IA la refait, et ce qui ne compile toujours pas n'est pas montré.
    if (!said.error) {
      said = await compiling(root, said, redo, async (before, problems) => {
        if (running.get(chatId) !== requestId) return null;
        did(l, t("Une modification ne compilait pas : l'IA la corrige"));
        const again = [...msgs.slice(-1), { role: "assistant", content: before.content }, { role: "user", content: redoRequest(problems) }];
        const req = buildReq(root, scope, msgs, used, true);
        // Les fichiers que l'IA veut changer sont joints, s'ils sont permis.
        const targets = scope === "project" ? editsOf(root, before.content).edits.map((e) => e.file).filter((f) => isReadable(f)) : [];
        const text = await withOther(l, root, requestId, () => running.get(chatId) === requestId, used, (x) => { used = x; }, (model, id) => api.aiChat({ ...req, model, messages: again, whole: scope === "project", scope: scope === "project" ? "file" : req.scope, mentioned: [...new Set([...(req.mentioned ?? []), ...targets])], requestId: id }));
        return running.get(chatId) === requestId ? corrected(root, text) : null;
      });
      if (running.get(chatId) !== requestId) return;
    }
    const ms = Date.now() - l.since;
    reply = said.error ? said : { ...said, model: used, ms, thinkMs: l.thinkMs, ...(l.steps.length ? { steps: l.steps, stepMs: l.stepMs } : {}) };
    void api.logEvent("PERF", `IA ${used} : réponse en ${seconds(ms)}, dont ${seconds(l.thinkMs)} d'attente du service, ${l.steps.length} étape(s), ${said.tokens ?? "?"} jetons`);
  } catch (e) {
    reply = { role: "assistant", content: errMsg(e), error: true };
    if (running.get(chatId) === requestId) void api.logEvent("ERREUR", `IA ${aiConfig(useStore.getState().settings.prefs, root).model}, après ${seconds(Date.now() - l.since)} : ${errMsg(e)}`);
  } finally {
    if (live.get(chatId) === l) live.delete(chatId);
  }
  if (running.get(chatId) !== requestId) return; // arrêtée entre-temps : sa réponse n'intéresse plus
  running.delete(chatId);
  pending.delete(chatId);
  addReply(root, chatId, reply);
}

/** Texte actuel d'un fichier ouvert dont l'IA parle (null : pas ouvert, on ne peut rien dire). */
const openText = (root: string, f: string) => getProject(root)?.buffers[f] ?? null;

/** Modifications d'une réponse dont le passage est introuvable (ou présent plusieurs fois) dans un fichier ouvert. */
function unplaced(root: string, content: string): (FailedEdit & { index: number })[] {
  return editsOf(root, content).edits.flatMap((e, index) => {
    const text = openText(root, e.file);
    const r = text === null ? null : applyEdit(text, e);
    return r && !r.ok ? [{ file: e.file, search: e.search, state: r.reason, index }] : [];
  });
}

/** Retire des modifications d'une réponse, en gardant les remarques des autres à leur place. */
function without<M extends AiMsg>(m: M, gone: number[]): M {
  if (!gone.length) return m;
  return {
    ...m, content: removeEdits(m.content, gone),
    ...(m.fixes ? { fixes: m.fixes.filter((f) => !gone.includes(f.edit)).map((f) => ({ ...f, edit: f.edit - gone.filter((g) => g < f.edit).length })) } : {}),
  };
}

/** Réponse dont les modifications `lost` sont remplacées par celles que l'IA vient de refaire. */
function merged({ unsure: _seen, ...first }: AiMsg & { unsure?: unknown }, lost: number[], next: AiMsg): AiMsg {
  const kept = without(first as AiMsg, lost);
  const n = parseEdits(kept.content).edits.length;
  const blocks = next.content.slice(Math.max(0, next.content.search(/^(?:[^\n]*pourquoi[^\n]*\n\s*)?<{7}/im)));
  const useless = (first.useless ?? 0) + (next.useless ?? 0);
  return {
    ...kept, ...(useless ? { useless } : {}), ...(next.cut ? { cut: true } : {}),
    content: parseEdits(next.content).edits.length ? `${kept.content}\n\n${blocks}`.trim() : kept.content || next.content,
    ...(kept.fixes || next.fixes ? { fixes: [...(kept.fixes ?? []), ...(next.fixes ?? []).map((f) => ({ ...f, edit: f.edit + n }))] } : {}),
  };
}

/** Réponse de l'IA dont les modifications mal placées sont rattrapées quand c'est sûr (voir `correctEdits`). */
async function corrected(root: string, reply: string): Promise<AiMsg & { unsure?: (FailedEdit & { index: number })[] }> {
  const { text: whole, cut } = takeCut(reply);
  // Coupée dans sa première modification : il ne reste rien de valable à montrer.
  const content = cut && !whole ? t("La réponse a été coupée avant la fin de sa première modification : il n'en reste rien d'utilisable.") : whole;
  const files = (getProject(root)?.tree ?? []).filter((x) => !x.is_dir).map((x) => x.path);
  const read = async (f: string) => getProject(root)?.buffers[f] ?? (await api.readText(root, f).catch(() => null));
  const { content: fixedContent, fixes } = await correctEdits(content, files, read).catch(() => ({ content, fixes: [] as EditFix[] }));
  const msg: AiMsg = { role: "assistant", content: fixes.length ? fixedContent : content, ...(fixes.length ? { fixes } : {}), ...(cut ? { cut } : {}) };
  // Le texte proposé est déjà dans le fichier (faute inventée par l'IA) : rien à accepter, on le dit au lieu d'une erreur rouge.
  const gone: number[] = [];
  const unsure: (FailedEdit & { index: number })[] = [];
  for (const [i, e] of parseEdits(msg.content).edits.entries()) {
    const f = matchPath(e.file, files);
    const text = files.includes(f) ? await read(f) : null;
    const why = text === null ? null : upsideDown(text, { ...e, file: f });
    if (why === "useless") gone.push(i);
    else if (why) unsure.push({ file: f, search: e.search, state: "inverted", index: i - gone.length });
  }
  return { ...(gone.length ? { ...without(msg, gone), useless: gone.length } : msg), ...(unsure.length ? { unsure } : {}) };
}

/** Ce qu'on dit à l'IA quand sa proposition ne compile pas. */
const redoRequest = (problems: string[]) => `Typhiv a essayé tes modifications : avec elles, le document ne compile plus.
${problems.slice(0, 6).map((p) => `- ${p}`).join("\n")}
Trouve la cause et refais ta réponse en entier, avec TOUTES les modifications (celles qui marchaient et celles qui sont corrigées), dans le même format de blocs : la partie du haut est toujours le texte ACTUEL du fichier. Réponds directement à la question de départ, sans parler de cet essai.`;

/** Ne garde que des modifications qui compilent, après `tries` corrections au plus par l'IA (voir `onlyCompiling`). */
async function compiling(root: string, said: AiMsg, tries: number, redo: (before: AiMsg, problems: string[]) => Promise<AiMsg | null>): Promise<AiMsg> {
  const r = await onlyCompiling<AiMsg>(said, {
    tries,
    check: (m) => trialOf(root, m.content, []),
    redo: async (before, problems) => {
      const next = await redo(before, problems);
      if (!next || !parseEdits(next.content).edits.length) return null;
      const { fixes: _old, cut: _cut, ...rest } = before;
      return { ...rest, content: next.content, ...(next.cut ? { cut: true } : {}), ...(next.fixes ? { fixes: next.fixes } : {}) };
    },
    files: (m) => editsOf(root, m.content).edits.map((e) => e.file),
    remove: without,
  });
  return r.content.trim() || r.useless ? r : { ...r, content: t("L'IA n'a pas trouvé de modification qui compile.") };
}

/** Range la réponse ; ses modifications s'affichent aussitôt dans le code (1er fichier ouvert à l'endroit voulu). */
function addReply(root: string, chatId: string, reply: AiMsg) {
  const data = addMsg(loadChats(root), chatId, reply);
  saveChats(root, data);
  changed();
  const chat = data.chats.find((c) => c.id === chatId);
  if (!chat) return;
  const index = chat.msgs.length - 1;
  const file = reviewMessage(root, chatId, index, reply);
  if (file) void reveal(root, file, reviewKey(chatId, index, editsOf(root, reply.content).edits.findIndex((e) => e.file === file)));
  void precheck(root, chatId, index, reply);
}

/**
 * Compilation d'essai : Typhiv applique en mémoire les modifications proposées et compile tout le projet (tableaux cités,
 * images, fichiers importés compris). null : rien à essayer, ou essai impossible.
 */
async function trialOf(root: string, content: string, states: EditState[]): Promise<(EditCheck | undefined)[] | null> {
  const p = getProject(root);
  const edits = editsOf(root, content).edits;
  // Pas de fichier principal choisi : le fichier modifié est essayé tout seul.
  const main = p ? compileTarget(p) ?? p.main ?? edits.find((e) => /\.typ$/i.test(e.file))?.file : null;
  if (!p || !main || !edits.length) return null;
  const unsaved = Object.fromEntries(Object.entries(p.buffers).filter(([k, v]) => p.saved[k] !== v));
  const exists = (f: string) => p.tree.some((x) => x.path === f && !x.is_dir);
  const checks = await trialChecks({
    root, main, unsaved, edits, states,
    read: (f) => (exists(f) ? api.readText(root, f) : Promise.resolve(null)),
    compile: (req) => api.checkCompile(req),
  }).catch(() => null);
  return checks?.some((c) => c !== undefined) ? checks : null;
}

/**
 * Vérifie tout de suite, dans chaque fichier visé (ouvert ou non), que le passage cité par l'IA existe bien une seule fois.
 * Sinon la modification est marquée « introuvable » sans attendre qu'on l'accepte : on peut demander à l'IA de la refaire.
 */
async function precheck(root: string, chatId: string, index: number, m: AiMsg) {
  if (m.role !== "assistant" || m.error) return;
  const edits = editsOf(root, m.content).edits;
  for (const [i, e] of edits.entries()) {
    const p = getProject(root);
    if (!p || (m.edits?.[i] ?? "todo") !== "todo" || !p.tree.some((x) => x.path === e.file && !x.is_dir)) continue;
    let text = p.buffers[e.file];
    if (text === undefined) {
      try { text = await api.readText(root, e.file); } catch { continue; }
    }
    const r = placeEdit(text, e);
    if (typeof r === "string") decide(root, reviewKey(chatId, index, i), r);
  }
}

/** Applique une modification acceptée. Elle passe par l'éditeur : Ctrl+Z l'annule. */
async function applyAiEdit(root: string, e: AiEdit): Promise<EditState> {
  const p = getProject(root);
  if (!p) return "todo";
  const exists = p.tree.some((x) => x.path === e.file && !x.is_dir);
  if (!exists) {
    const r = applyEdit(null, e);
    if (!r.ok) return r.reason;
    try { await api.createFile(root, e.file, r.text); } catch (err) { toast("error", errMsg(err)); return "todo"; }
    await refreshTree(root);
    await openFile(root, e.file);
    return "ok";
  }
  let text = p.buffers[e.file];
  if (text === undefined) {
    try { text = await api.readText(root, e.file); } catch (err) { toast("error", errMsg(err)); return "todo"; }
    const t = text;
    updateProject(root, (q) => ({ buffers: { ...q.buffers, [e.file]: t }, saved: { ...q.saved, [e.file]: t } }));
  }
  const r = applyEdit(text, e);
  if (!r.ok) return r.reason;
  await writeRange(root, e.file, text, { from: r.from, to: r.to, insert: r.text.slice(r.from, r.text.length - (text.length - r.to)) });
  return "ok";
}

/** Remplace un passage : dans l'éditeur si le fichier y est affiché (Ctrl+Z l'annule), sinon dans son onglet. */
async function writeRange(root: string, file: string, text: string, at: { from: number; to: number; insert: string }) {
  const h = editors[root];
  if (getProject(root)?.active === file && h && h.getText() === text) { h.replaceRange(at.from, at.to, at.insert); return; }
  updateProject(root, (q) => ({
    ...(q.buffers[file] === undefined ? { buffers: { ...q.buffers, [file]: text }, saved: { ...q.saved, [file]: text } } : {}),
    rev: { ...q.rev, [file]: (q.rev[file] ?? 0) + 1 }, tabs: q.tabs.includes(file) ? q.tabs : [...q.tabs, file],
  }));
  setBuffer(root, file, text.slice(0, at.from) + at.insert + text.slice(at.to));
}

/** Ce que fait l'IA en ce moment, avec le temps qui passe : on voit qu'elle travaille, et sur quoi. */
const SILENT_MS = 30_000;
/** Ce que l'IA pense et écrit, au fil de l'eau. Suit la fin du texte, sauf si on remonte pour relire. */
function LiveBox({ flow }: { flow: LiveFlow }) {
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => { const b = box.current; if (b && follow.current) b.scrollTop = b.scrollHeight; });
  const parts = flow.parts.map((p) => ({ kind: p.kind, text: shown(p) })).filter((p) => p.text.trim());
  if (!parts.length) return null;
  return (
    <div ref={box} data-live-box className="max-h-64 space-y-1 overflow-auto rounded border border-line bg-raise/40 p-2 text-[11px]"
      onScroll={(e) => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24; }}>
      {parts.map((p, i) => (
        <div key={i} data-live={p.kind} className={cx("whitespace-pre-wrap break-words [overflow-wrap:anywhere]", p.kind === "thought" && "italic text-dim", p.kind === "step" && "text-ok", p.kind === "code" && "font-mono text-acc")}>
          {p.kind === "thought" && <span className="mr-1 not-italic">💭</span>}
          <span data-no-i18n>{p.kind === "step" ? `✓ ${p.text}` : p.text}</span>
        </div>
      ))}
    </div>
  );
}
function LiveStatus({ l, children }: { l: Live | undefined; children?: React.ReactNode }) {
  const open = useStore((s) => s.settings.prefs["aiLive"] !== false);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 200); return () => clearInterval(id); }, []);
  if (!l) return <div className="flex items-center gap-2 text-[12px] text-dim"><span className="flex-1">L'IA réfléchit…</span>{children}</div>;
  const last = l.steps.at(-1);
  const now = l.flow.parts.length > l.flow.mark ? l.flow.parts.at(-1)!.kind : null;
  const quiet = l.thinkingSince !== null && Date.now() - Math.max(l.thinkingSince, l.flow.heardAt) > SILENT_MS;
  return (
    <div className="space-y-1 text-[12px] text-dim">
    {open && <LiveBox flow={l.flow} />}
    {l.access && (
      <div className="space-y-1.5 rounded border border-acc p-2 text-fg" role="alert" data-access>
        <p>{t("L'IA demande l'autorisation de {what}.", { what: l.access.what })}</p>
        <p className="text-[11px] text-dim">Pour cette question seulement. Rien n'est modifié sans votre accord.</p>
        <div className="flex gap-2">
          <button className="rounded bg-acc px-2 py-1 text-[12px] text-[var(--on-acc)]" data-allow onClick={() => l.access?.answer(true)}>Autoriser</button>
          <button className="rounded bg-raise px-2 py-1 text-[12px] hover:bg-line" data-refuse onClick={() => l.access?.answer(false)}>Refuser</button>
        </div>
      </div>
    )}
    <div className="flex items-center gap-2">
    <span className="min-w-0 flex-1" data-live-step>
      <span className="block">
        {l.thinkingSince !== null || !last ? (now === "text" || now === "code" ? <span>L'IA écrit…</span> : <span>L'IA réfléchit…</span>) : <><span data-no-i18n>{last}</span>…</>}{" "}
        <span className="whitespace-nowrap tabular-nums text-fg" data-elapsed data-no-i18n>{seconds(Date.now() - l.since)}</span>
      </span>
      {l.thinkingSince !== null && last && <span className="block truncate text-[11px]" data-no-i18n>✓ {last}{l.steps.length > 1 ? ` (${l.steps.length})` : ""}</span>}
      {l.both && <span className="block text-[11px]" data-both>{t("Réponse lente : {model} essaie en même temps, le premier prêt est gardé.", { model: l.both })}</span>}
      {quiet && !l.both && (
        <span className="block text-[11px] text-warn" data-silent>Le service n'a encore rien renvoyé : il est peut-être surchargé. Vous pouvez arrêter et choisir un autre modèle avec ⚙.</span>
      )}
      {quiet && l.other && <button className="mt-0.5 rounded bg-raise px-1.5 py-0.5 text-[11px] text-acc hover:bg-line" data-swap title={t("Continuer cette question avec {model}", { model: l.other })} onClick={() => swapModel(l)}>Essayer l'autre modèle</button>}
    </span>
    <button className="shrink-0 rounded bg-raise px-1.5 py-0.5 text-[11px] hover:bg-line" data-live-toggle title="Montrer ou cacher ce que l'IA écrit pendant qu'elle travaille" onClick={() => void setPref("aiLive", !open)}>{open ? "Masquer" : "Voir en direct"}</button>
    {children}
    </div>
    </div>
  );
}

/** Panneau « Assistant IA » : plusieurs discussions par projet ; l'IA propose, l'utilisateur accepte ou refuse. */
export function AiPanel({ project }: { project: Project }) {
  const on = useStore((s) => s.settings.prefs["aiEnabled"] === true);
  if (!on) return <p className="px-3 text-[12px] text-dim">L'assistant IA est désactivé : activez-le dans Réglages → Assistant IA.</p>;
  return <AiChatView project={project} />;
}

function AiChatView({ project }: { project: Project }) {
  const root = project.root;
  const prefs = useStore((s) => s.settings.prefs);
  const online = useStore((s) => s.online);
  const cfg = useMemo(() => aiConfig(prefs, root), [prefs, root]);
  const web = cfg.preset.kind === "web";
  const [data, setData] = useState<AiChats>(() => loadChats(root));
  const [, setTick] = useState(0);
  // Brouillon gardé en mémoire (lib/ai.ts) : passer aux Snippets ou à un autre panneau puis revenir ne l'efface plus.
  const [text, setTextState] = useState(() => loadDraft(root));
  const setText = (v: string) => { setTextState(v); saveDraft(root, v); };
  useEffect(() => {
    const reload = () => setTextState(loadDraft(root));
    reload();
    window.addEventListener(DRAFT_EVENT, reload);
    return () => window.removeEventListener(DRAFT_EVENT, reload);
  }, [root]);
  const debugMode = prefs["aiDebug"] === true;
  const [scope, setScope] = useState<Scope>(() => scopeOf(prefs));
  const [picking, setPicking] = useState(false);
  const [list, setList] = useState(false);
  const [gear, setGear] = useState(false);
  const [services, setServices] = useState(false);
  const [more, setMore] = useState(false);
  const [keyRev, setKeyRev] = useState(0);
  const [sites, setSites] = useState(false);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reload = () => { setData(loadChats(root)); setTick((t) => t + 1); };
    reload();
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [root]);
  useEffect(() => {
    setHasKey(null);
    if (cfg.preset.needsKey) void api.aiKeyStatus(cfg.preset.id).then(setHasKey).catch(() => setHasKey(false));
  }, [cfg.preset.id, cfg.preset.needsKey, gear, keyRev]);

  const chat = data.chats.find((c) => c.id === data.current) ?? null;
  const busy = !!chat && pending.has(chat.id);
  const last = chat?.msgs.at(-1);
  const awaitingPaste = web && last?.role === "user";
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [chat?.msgs.length, busy]);
  useEffect(() => { chat?.msgs.forEach((m, i) => reviewMessage(root, chat.id, i, m)); }, [chat, root]);
  const diags = useStore((s) => s.projects[root]?.compile.diagnostics);
  const errors = useMemo(() => (diags ?? []).filter((d) => d.severity === "error").length, [diags]);

  const update = (d: AiChats) => { storeChats(root, d); setData(d); };
  const canSend = online || !!cfg.preset.offline || web;
  const chatId = () => { if (chat) return chat.id; const d = newChat(loadChats(root)); update(d); return d.current!; };

  const copyPrompt = async (msgs: { role: string; content: string }[]) => {
    try {
      const prompt = await api.aiPrompt(buildReq(root, scope, msgs));
      await navigator.clipboard.writeText(prompt);
      toast("info", prompt.length > 100000
        ? `Demande copiée (${prompt.length} caractères). Si le site la refuse car trop longue, choisissez « L'IA lit le fichier ouvert ».`
        : "Demande copiée : collez-la dans l'IA de votre choix (Ctrl+V).");
      setSites(true);
      return true;
    } catch (e) { toast("error", errMsg(e)); return false; }
  };

  const [files, setFiles] = useState<string[]>([]);
  const cited = useMemo(() => (scope === "none" || awaitingPaste ? [] : mentionedFiles(text, projectFiles(root))), [text, scope, root, awaitingPaste]);
  const picked = useMemo(() => pickedFiles(prefs, root, project.tree.filter((x) => !x.is_dir).map((x) => x.path)), [prefs, root, project.tree]);
  const explores = !web && prefs["aiAgent"] !== false;
  // Ce que les fichiers lus ajoutent à chaque question : visible AVANT d'envoyer.
  const tokens = useMemo(() => contextTokens(explores && scope === "project" ? "file" : scope, project.tree, { active: project.active, tabs: project.tabs, picked, cited }), [explores, scope, project.tree, project.active, project.tabs, picked, cited]);
  // Pièces jointes choisies : leur chemin suffit, elles sont lues au moment d'envoyer.
  const attach = async () => {
    const picked = await openDialog({ multiple: true, directory: false, title: t("Joindre un PDF ou une image pour l'IA"), filters: [{ name: "PDF, images", extensions: ["pdf", "png", "jpg", "jpeg", "webp", "gif"] }] });
    if (picked) setFiles((f) => [...new Set([...f, ...picked])].slice(0, 5));
  };
  // « 👁 » : la page affichée dans l'aperçu, jointe comme une capture d'écran.
  const main = compileTarget(project);
  const showPage = async () => {
    if (!main) return;
    const unsaved = Object.fromEntries(Object.entries(project.buffers).filter(([k, v]) => project.saved[k] !== v));
    try {
      const [png] = await api.pageImage({ root, main, overlay: unsaved }, previews[root]?.page() ?? 1);
      const p = await api.aiSavePasted(png, "png");
      setFiles((f) => [...f, p].slice(0, 5));
    } catch (e) { toast("error", errMsg(e)); }
  };
  // Capture d'écran collée dans la question : rangée hors du projet, puis jointe.
  const onPaste = (e: React.ClipboardEvent) => {
    const img = [...e.clipboardData.items].find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
    if (!img) return;
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result).split(",")[1] ?? "";
      void api.aiSavePasted(data, img.type.split("/")[1] ?? "png").then((p) => setFiles((f) => [...f, p].slice(0, 5))).catch((err) => toast("error", errMsg(err)));
    };
    reader.readAsDataURL(img);
  };

  const send = async () => {
    const q = text.trim();
    if (!q) return;
    // Pendant une réponse : on l'arrête et la nouvelle question part à la place.
    if (busy && chat) { if (!canSend) return; stopAi(root, chat.id); }
    if (awaitingPaste) {
      const id = chat!.id;
      void corrected(root, q).then((r) => compiling(root, r, 0, async () => null)).then((r) => addReply(root, id, r));
      setText(""); setSites(false);
      return;
    }
    if (!canSend) { toast("info", "Vous êtes hors ligne : ce service d'IA a besoin d'internet. (Ollama et LM Studio, eux, fonctionnent hors ligne.)"); return; }
    const id = chatId();
    setText("");
    const joined = files;
    setFiles([]);
    if (web) {
      const d = addMsg(loadChats(root), id, { role: "user", content: q, ...(joined.length ? { files: joined } : {}) });
      update(d);
      await copyPrompt(toSend(d.chats.find((c) => c.id === id)?.msgs ?? []));
      return;
    }
    void ask(root, id, q, scope, joined);
  };

  const rename = async () => {
    if (!chat) return;
    const name = await askText({ title: "Renommer la discussion", label: "Nom de la discussion", initial: chat.title, confirm: "Renommer" });
    if (name !== null && name.trim()) update(renameChat(loadChats(root), chat.id, name));
  };

  // Mode débogage, envoyé tout de suite (en copier-coller : seulement préparé).
  const fixErrors = () => {
    if (busy || !canSend) return;
    // Les fichiers en erreur sont cités : l'IA a alors le droit de les lire, même réglée sur le fichier ouvert.
    const p = getProject(root), bad = (p?.compile.diagnostics ?? []).filter((d) => d.severity === "error");
    const places = [...new Set(bad.map((d) => d.file ?? p?.main).filter((f) => !!f && isReadable(f)))].slice(0, 5).join(", ");
    askAi(root, places ? t("Explique simplement chaque erreur de compilation et corrige-la ({files}).", { files: places }) : t("Explique simplement chaque erreur de compilation et corrige-la."), { debug: true });
  };

  // Cartes de démarrage : le passage sélectionné dans l'éditeur, sinon le fichier ouvert.
  const start = (kind: Starter) => {
    const file = project.active;
    const sel = editors[root]?.selection() ?? null;
    if (!file || !isReadable(file)) { toast("info", "Ouvrez d'abord le fichier à relire."); return; }
    if (scope === "none" && !sel) { toast("info", "L'IA ne lit aucun fichier : sélectionnez un passage, ou changez ce choix sous la question."); return; }
    askAi(root, starterQuestion(kind, file, sel, t));
  };

  const removeChat = async () => {
    if (!chat) return;
    const ok = chat.msgs.length === 0 || await askConfirm({ title: "Supprimer la discussion", message: `« ${chat.title || "Nouvelle discussion"} » sera effacée de cet ordinateur.`, confirm: "Supprimer", danger: true });
    if (ok) update(deleteChat(loadChats(root), chat.id));
  };

  const openInstructions = async () => {
    // Déjà écrites (même déplacées dans un autre dossier) : on les ouvre ; sinon on les crée dans « settings ».
    const found = findInstructions((getProject(root)?.tree ?? []).filter((e) => !e.is_dir).map((e) => e.path));
    if (!found) {
      try { await api.createFile(root, INSTRUCTIONS_FILE, INSTRUCTIONS_TEMPLATE); await refreshTree(root); } catch (e) { toast("error", errMsg(e)); return; }
    }
    await openFile(root, found ?? INSTRUCTIONS_FILE);
  };

  return (
    <div className="flex h-full min-h-0 flex-col px-3 pb-3">
      {/* Discussions : ouvrir, créer, supprimer */}
      <div className="mb-2 flex items-center gap-1">
        <button className="flex min-w-0 flex-1 items-center gap-1 rounded bg-raise px-2 py-1 text-left text-[12px] hover:bg-line" aria-expanded={list} onClick={() => setList(!list)} title="Voir toutes les discussions de ce projet">
          <span className="min-w-0 flex-1 truncate" data-no-i18n>{chat?.title || "Nouvelle discussion"}</span><span className="shrink-0" data-chat-arrow>▾</span>
        </button>
        <button className="rounded bg-raise px-2 py-1 text-[12px] hover:bg-line disabled:opacity-40" title="Renommer cette discussion" aria-label="Renommer cette discussion" disabled={!chat} onClick={() => void rename()}>✎</button>
        <button className="rounded bg-raise px-2 py-1 text-[12px] hover:bg-line" title="Commencer une nouvelle discussion" aria-label="Nouvelle discussion" onClick={() => { update(newChat(loadChats(root))); setList(false); }}>＋</button>
        <button className="rounded bg-raise px-2 py-1 text-[12px] hover:bg-line hover:text-bad disabled:opacity-40" title="Supprimer cette discussion" aria-label="Supprimer cette discussion" disabled={!chat} onClick={() => void removeChat()}>🗑</button>
      </div>
      {list && (
        <div className="mb-2 max-h-56 overflow-auto rounded-md border border-line">
          {data.chats.length === 0 && <p className="p-2 text-[12px] text-dim">Aucune discussion pour l'instant.</p>}
          {data.chats.map((c) => (
            <div key={c.id} className={cx("flex items-center gap-1 px-2 py-1 text-[12px] hover:bg-raise", c.id === data.current && "bg-raise")}>
              <button className="min-w-0 flex-1 truncate text-left" onClick={() => { update({ ...loadChats(root), current: c.id }); setList(false); }}>
                <span data-no-i18n>{c.title || "Nouvelle discussion"}</span>
              </button>
              {pending.has(c.id) && <span className="text-dim">…</span>}
              <button className="text-dim hover:text-bad" title="Supprimer cette discussion" aria-label="Supprimer cette discussion" onClick={() => update(deleteChat(loadChats(root), c.id))}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* Messages */}
      <div className="min-h-0 flex-1 space-y-2 overflow-auto">
        {(!chat || chat.msgs.length === 0) && (
          <div className="space-y-2 pt-1 text-[12px] text-dim">
            {!web && ([
              ["Corriger les fautes", "Orthographe et grammaire, sans toucher au reste", () => start("fix"), false],
              ["Améliorer ce texte", "Des phrases plus claires, même sens", () => start("improve"), false],
              ["Expliquer l'erreur", errors ? "Pourquoi le document ne compile pas, et comment le réparer" : "Le document compile : aucune erreur", fixErrors, !errors],
            ] as [string, string, () => void, boolean][]).map(([title, sub, run, off]) => (
              <button key={title} data-starter disabled={off || !canSend} onClick={run} className="block w-full rounded-lg border border-line px-3 py-2 text-left hover:bg-raise disabled:opacity-50 disabled:hover:bg-transparent">
                <span className="block text-[13px] font-medium text-fg">{title}</span><span className="block text-[11px]">{sub}</span>
              </button>
            ))}
            <p>Ou écrivez votre demande : l'IA propose, vous acceptez ou refusez chaque modification.</p>
            {web ? <p>Mode copier-coller : Typhiv copie la demande, vous la collez dans une IA sur le web, puis vous collez sa réponse ici.</p>
              : !cfg.preset.offline && <p>Le texte envoyé passe par ce service sur internet. Avec Ollama ou LM Studio, rien ne quitte l'ordinateur.</p>}
            <button className="text-acc hover:underline" onClick={() => void openInstructions()}>Écrire les consignes de ce projet pour l'IA</button>
          </div>
        )}
        {chat?.msgs.map((m, i) => (
          <Bubble key={i} m={m} root={root} chatId={chat.id} index={i}
            onRetry={i === chat.msgs.length - 1 && m.error && !busy ? () => { update(dropLastError(loadChats(root), chat.id)); void ask(root, chat.id, null, scope); } : undefined}
            onFix={i === chat.msgs.length - 1 && !busy && canSend && !web ? (failed) => void ask(root, chat.id, fixQuestion(failed, t), scope) : undefined}
            onAsk={i !== chat.msgs.length - 1 || busy ? undefined : web ? setText : canSend ? (q) => void ask(root, chat.id, q, scope) : undefined} />
        ))}
        {busy && chat && (
          <LiveStatus l={live.get(chat.id)}>
            <button className="shrink-0 rounded border border-bad/50 px-2 py-0.5 text-[11px] text-bad hover:bg-raise" data-stop title="Couper la réponse en cours" onClick={() => stopAi(root, chat.id)}>■ Arrêter</button>
          </LiveStatus>
        )}
        {errors > 0 && !busy && (web || !!chat?.msgs.length) && <button className="w-full rounded border border-bad/50 px-2 py-1 text-left text-[12px] text-bad hover:bg-raise" onClick={fixErrors}
          title="Mode débogage Typst : l'IA reçoit le code autour de chaque erreur et un guide des erreurs fréquentes">{errors === 1 ? "1 erreur de compilation : demander à l'IA de la corriger" : `${errors} erreurs de compilation : demander à l'IA de les corriger`}</button>}
        <div ref={bottom} />
      </div>

      {/* Question (ou, en mode copier-coller, la réponse à coller) */}
      <div className="mt-2 space-y-1">
        {web && (sites || awaitingPaste) && (
          <div className="flex flex-wrap gap-1 text-[11px]">
            <span className="text-dim">Ouvrir :</span>
            {SITES.map(([n, u]) => <button key={n} className="rounded bg-raise px-1.5 hover:bg-line" data-no-i18n onClick={() => void openExternal(u)}>{n}</button>)}
          </div>
        )}
        {services && (
          <div className="max-h-72 overflow-auto rounded-lg border border-line bg-pane p-1">
            <ServiceList value={cfg.preset.id} rev={keyRev} onPick={(p) => { void setPref("aiProjectProvider", withProjectProvider(prefs, root, p.id)); setServices(false); }} />
          </div>
        )}
        {gear && <div className="max-h-80 overflow-auto rounded-lg border border-line p-2"><PresetSettings preset={cfg.preset} onKey={() => setKeyRev((n) => n + 1)} /></div>}
        {cfg.preset.needsKey && hasKey === false && !gear && !services && (
          <p className="rounded-lg border border-warn/50 p-2 text-[12px]">Aucune clé pour ce service. <button className="text-acc hover:underline" onClick={() => setGear(true)}>Ajouter la clé</button></p>
        )}
        {picking && scope === "picked" && <FilePicker root={root} project={project} picked={picked} onClose={() => setPicking(false)} />}
        <div className="rounded-lg border border-line bg-raise focus-within:border-acc">
        <textarea className="h-20 w-full resize-none border-0 bg-transparent p-2 text-[12px] outline-none" value={text}
          placeholder={awaitingPaste ? "Collez ici la réponse de l'IA du site web…" : "Votre question… (Entrée pour envoyer, Maj+Entrée pour aller à la ligne)"} onChange={(e) => setText(e.target.value)} onPaste={onPaste}
          onKeyDown={(e) => { if (sendsOnKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); void send(); } }} />
        {(files.length > 0 || cited.length > 0) && (
          <div className="flex flex-wrap items-center gap-1 px-2 pb-1 text-[11px]" data-attachments>
            {files.map((f) => (
              <span key={f} className="flex items-center gap-0.5 rounded bg-line px-1.5" title={f}>
                📎 <span data-no-i18n>{f.split(/[\\/]/).pop()}</span>
                <button className="text-dim hover:text-bad" title="Retirer" onClick={() => setFiles((x) => x.filter((y) => y !== f))}>×</button>
              </span>
            ))}
            {cited.length > 0 && <span className="text-dim" data-cited>{t("L'IA lira aussi : {files}", { files: cited.join(", ") })}</span>}
          </div>
        )}
        <div className="flex items-center gap-0.5 px-1 pb-1">
          {!awaitingPaste && <button className={TOOL} title="Joindre un PDF ou une image (vous pouvez aussi coller une capture d'écran dans la question)" aria-label="Joindre un PDF ou une image" onClick={() => void attach()}>📎</button>}
          {!awaitingPaste && !web && main && <button className={TOOL} data-show-page title="Montrer à l'IA la page affichée dans l'aperçu (son image est jointe à la question)" aria-label="Montrer la page à l'IA" onClick={() => void showPage()}>👁</button>}
          <button className={cx(TOOL, debugMode && "bg-acc text-[var(--on-acc)] hover:bg-acc")} data-debug-toggle aria-pressed={debugMode} aria-label="Mode débogage"
            title="Mode débogage Typst : l'IA se concentre sur les erreurs de compilation (code autour de chaque erreur, guide des erreurs fréquentes, modèle le plus fort)"
            onClick={() => void setPref("aiDebug", !debugMode)}>🐞</button>
          <button className={cx(TOOL, "text-dim")} aria-label="Plus d'actions" title="Consignes du projet, copier la demande" aria-expanded={more} onClick={() => setMore(!more)}>⋯</button>
          <span className="flex-1" />
          <Btn kind="primary" disabled={!text.trim() || !canSend} onClick={() => void send()}>
            {awaitingPaste ? "Ajouter la réponse" : web ? "Copier la demande" : busy ? "Arrêter et envoyer" : "Envoyer"}
          </Btn>
        </div>
        </div>
        {(more || awaitingPaste) && (
          <div className="flex flex-wrap gap-x-3 px-1 text-[11px]">
            {awaitingPaste
              ? <button className="text-acc hover:underline" onClick={() => void copyPrompt(toSend(chat!.msgs))}>Recopier la demande</button>
              : <button className="text-dim hover:text-fg" title="Copier tout ce que l'IA recevrait (consignes, fichiers, discussion et votre question) pour le coller ailleurs"
                  onClick={() => void copyPrompt([...toSend(chat?.msgs ?? []), ...(text.trim() ? [{ role: "user", content: text.trim() }] : [])])}>⧉ Copier la demande</button>}
            <button className="text-dim hover:text-fg" onClick={() => void openInstructions()}>Consignes du projet</button>
          </div>
        )}
        <div className="flex items-center gap-1">
          <button className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left hover:bg-raise" title="Service d'IA utilisé dans ce projet" aria-expanded={services} data-service-chip onClick={() => { setServices(!services); setGear(false); }}>
            <ServiceBadge id={cfg.preset.id} size={18} />
            <span className="min-w-0 flex-1"><span className="block truncate text-[11px]">{cfg.preset.label}</span>{!web && <span className="block truncate text-[10px] text-dim" data-no-i18n>{cfg.model || "—"}</span>}</span>
            <span className="text-dim">▾</span>
          </button>
          <button className={cx("rounded-md px-1.5 py-1 text-[12px] hover:bg-raise", gear ? "text-acc" : "text-dim")} title="Clé, modèle et adresse de ce service" aria-label="Réglages du service" onClick={() => { setGear(!gear); setServices(false); }}>⚙</button>
          <select className="min-w-0 flex-1 rounded-md bg-raise px-1 py-1 text-[11px]" value={scope} title="Ce que l'IA peut lire" aria-label="Ce que l'IA peut lire"
            onChange={(e) => { const s = e.target.value as Scope; setScope(s); setPicking(s === "picked"); void setPref("aiScope", s); }}>
            <option value="project">L'IA lit tout le projet</option>
            <option value="file">L'IA lit le fichier ouvert</option>
            <option value="tabs">L'IA lit les onglets ouverts</option>
            <option value="picked">L'IA lit les fichiers que je coche</option>
            <option value="none">L'IA ne lit aucun fichier</option>
          </select>
        </div>
        {debugMode && <p className="text-[11px] text-acc" data-debug-on>🐞 Mode débogage : l'IA se concentre sur les erreurs de compilation.</p>}
        {!awaitingPaste && (
          <div className="flex flex-wrap items-center gap-x-2 text-[11px]" data-tokens>
            {scope === "picked" && <button className={picked.length ? "text-acc hover:underline" : "text-warn hover:underline"} onClick={() => setPicking(!picking)}>
              {picked.length === 0 ? "Aucun fichier coché : choisir…" : picked.length === 1 ? "1 fichier coché : changer…" : t("{n} fichiers cochés : changer…", { n: String(picked.length) })}</button>}
            <span className={tokens > 20000 ? "text-warn" : "text-dim"} title="Estimation de ce que les fichiers lus ajoutent à chaque question (les consignes et la discussion s'y ajoutent)">
              {t(explores && scope === "project" ? "Au départ : environ {n} jetons (l'IA lit les autres fichiers si besoin)" : "Fichiers lus : environ {n} jetons par question", { n: tokens >= 1000 ? `${Math.round(tokens / 1000)} 000` : String(tokens) })}</span>
          </div>
        )}
        {!canSend && <p className="text-[11px] text-dim">Hors ligne : ce service a besoin d'internet.</p>}
      </div>
    </div>
  );
}

const TOOL = "rounded-md px-1.5 py-1 text-[12px] hover:bg-line";

/** Cases à cocher : les fichiers texte du projet que l'IA peut lire (gardé pour chaque projet). */
export function FilePicker({ root, project, picked, onClose }: { root: string; project: Pick<Project, "tree" | "tabs">; picked: string[]; onClose: () => void }) {
  const files = project.tree.filter((x) => !x.is_dir && isReadable(x.path) && !isInstructionsFile(x.path));
  const set = (list: string[]) => void setPref("aiPicked", withPicked(useStore.getState().settings.prefs, root, list));
  const small = "rounded bg-raise px-1.5 py-0.5 hover:bg-line";
  return (
    <div className="rounded border border-line p-1 text-[11px]" data-picker>
      <div className="flex flex-wrap items-center gap-1 pb-1">
        <button className={small} onClick={() => set(files.filter((f) => project.tabs.includes(f.path)).map((f) => f.path))}>Les onglets ouverts</button>
        <button className={small} onClick={() => set(files.map((f) => f.path))}>Tout cocher</button>
        <button className={small} onClick={() => set([])}>Tout décocher</button>
        <button className={cx(small, "ml-auto")} onClick={onClose}>Fermer</button>
      </div>
      <div className="max-h-40 overflow-auto">
        {files.map((f) => (
          <label key={f.path} className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 hover:bg-raise">
            <input type="checkbox" checked={picked.includes(f.path)} onChange={(e) => set(e.target.checked ? [...picked, f.path] : picked.filter((x) => x !== f.path))} />
            <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]" data-no-i18n>{f.path}</span>
            <span className="shrink-0 text-dim" data-no-i18n>≈ {Math.max(1, Math.round(f.size / 3.5))}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** Bulle d'un message. `onAsk` : renvoie une demande à l'IA (ou la prépare dans la zone de texte en mode copier-coller). */
function Bubble({ m, root, chatId, index, onRetry, onFix, onAsk }: { m: AiMsg; root: string; chatId: string; index: number; onRetry?: () => void; onFix?: (failed: FailedEdit[]) => void; onAsk?: (q: string) => void }) {
  const parsed = useMemo(() => (m.role === "assistant" && !m.error ? editsOf(root, m.content) : null), [m, root]);
  const latex = useMemo(() => (parsed ? latexInReply(parsed.edits, splitCode(parsed.text)) : []), [parsed]);
  if (m.role === "user") {
    return (
      <div className="ml-6 rounded bg-raise px-2 py-1.5 text-[12px]">
        <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]" data-no-i18n>{m.content}</div>
        {m.files?.map((f) => <div key={f} className="mt-0.5 truncate text-[11px] text-dim" title={f}>📎 <span data-no-i18n>{f.split(/[\\/]/).pop()}</span></div>)}
      </div>
    );
  }
  if (m.stopped) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-dim" data-stopped>
        <span>■ Réponse arrêtée.</span>
        {onRetry && <button className="rounded bg-raise px-2 py-0.5 text-[11px] hover:bg-line" onClick={onRetry}>↻ Réessayer</button>}
      </div>
    );
  }
  if (m.error) {
    const [main, ...rest] = m.content.split("\n--\n");
    return (
      <div className="rounded border border-bad/50 px-2 py-1.5 text-[12px]">
        <p className="text-bad">{main}</p>
        {rest.length > 0 && <details className="mt-1 text-dim"><summary className="cursor-pointer">Détails techniques</summary><pre className="whitespace-pre-wrap break-all text-[10px]">{rest.join("\n")}</pre></details>}
        {onRetry && <button className="mt-1 rounded bg-raise px-2 py-0.5 text-[11px] hover:bg-line" onClick={onRetry}>↻ Réessayer</button>}
      </div>
    );
  }
  return (
    <div className="space-y-1.5 text-[12px]">
      {(parsed!.text.length > 500 || /^\s*\|.*\|\s*$/m.test(parsed!.text)) && (
        <button className="float-right ml-2 rounded bg-raise px-1.5 py-0.5 text-[11px] text-dim hover:bg-line hover:text-fg" data-enlarge title="Lire cette réponse dans une grande fenêtre" onClick={() => useStore.setState({ modal: { type: "ai-reply", text: parsed!.text } })}>⤢ Agrandir</button>
      )}
      {splitCode(parsed!.text).map((p, i) => p.type === "text"
        ? <div key={i} className="md ai-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(p.text) }}
            onClick={(e) => { const a = (e.target as HTMLElement).closest("a[data-ext]"); if (a) { e.preventDefault(); void openExternal(a.getAttribute("href")!); } }} />
        : <CodeBlock key={i} code={p.code} root={root} />)}
      {m.steps && m.steps.length > 0 && (
        <details className="text-[11px] text-dim" data-steps>
          <summary className="cursor-pointer">{m.steps.length === 1 ? "Ce que l'IA a consulté (1 étape)" : t("Ce que l'IA a consulté ({n} étapes)", { n: String(m.steps.length) })}</summary>
          <ol className="list-decimal pl-5">{m.steps.map((s, i) => <li key={i} data-no-i18n>{s}{m.stepMs?.[i] !== undefined && <span className="opacity-70"> · {seconds(m.stepMs[i]!)}</span>}</li>)}</ol>
        </details>
      )}
      {m.model && <p className="text-[10px] text-dim" data-model title="Modèle qui a répondu"><span data-no-i18n>{m.model}</span>{m.ms !== undefined && <span data-time title={t("{think} à attendre l'IA, {own} de travail de Typhiv (lire, compiler)", { think: seconds(m.thinkMs ?? 0), own: seconds(m.ms - (m.thinkMs ?? 0)) })}> · {t("réponse en {time}", { time: seconds(m.ms) })}</span>}{m.tokens ? <> · {t("{n} jetons", { n: m.tokens.toLocaleString() })}</> : null}</p>}
      {m.nothing && <p className="text-[11px] text-warn" data-nothing>L'IA n'a proposé aucune modification : rien n'a changé dans vos fichiers, même si sa réponse dit le contraire.</p>}
      {parsed!.edits.length > 0 && <EditsCard edits={parsed!.edits} states={m.edits} fixes={m.fixes} checks={m.checks} root={root} chatId={chatId} index={index} onFix={onFix} onAsk={onAsk} />}
      {m.cut && (
        <div className="rounded border border-warn/60 px-2 py-1 text-[11px]" data-cut>
          <p className="text-warn">⚠ Réponse coupée : elle était trop longue pour ce modèle, il manque la fin. Les modifications montrées sont entières, mais il peut en manquer.</p>
          {onAsk && <button className="mt-0.5 text-acc hover:underline" onClick={() => onAsk(t("Ta réponse a été coupée. Donne seulement la suite, sans refaire les modifications déjà proposées."))}>Demander la suite</button>}
        </div>
      )}
      {!!m.useless && <p className="rounded border border-line px-2 py-1 text-[11px] text-dim" data-useless>{m.useless === 1 ? "1 correction inutile écartée : votre fichier contient déjà le texte proposé." : t("{n} corrections inutiles écartées : votre fichier contient déjà les textes proposés.", { n: String(m.useless) })}</p>}
      {m.dropped && m.dropped.length > 0 && (
        <div className="rounded border border-warn/60 px-2 py-1 text-[11px]" data-dropped>
          <p className="text-warn">{m.dropped.length === 1 ? "1 modification écartée : avec elle, le document ne compile plus." : t("{n} modifications écartées : avec elles, le document ne compile plus.", { n: String(m.dropped.length) })}</p>
          <ul className="list-disc pl-4 text-dim">{m.dropped.slice(0, 4).map((d, i) => <li key={i} data-no-i18n>{d.err}</li>)}</ul>
          {onAsk && <button className="mt-0.5 text-acc hover:underline" onClick={() => onAsk(brokenQuestion(m.dropped![0]!.file, m.dropped![0]!.err))}>Demander à l'IA de réessayer</button>}
        </div>
      )}
      {latex.length > 0 && (
        <div className="rounded border border-warn/60 px-2 py-1 text-[11px]" data-latex-warning>
          <p className="text-warn">{t("⚠ Ce code contient du LaTeX ({list}) : Typst ne le comprend pas, il produira des erreurs.", { list: latex.slice(0, 6).join(", ") })}</p>
          {onAsk && <button className="mt-0.5 text-acc hover:underline" onClick={() => onAsk(latexQuestion(latex, t))}>↻ Demander à l'IA de le réécrire en Typst</button>}
        </div>
      )}
      <button className="text-[10px] text-dim hover:text-fg hover:underline" data-report title="Réponse choquante ou dangereuse : prépare un mail pour l'auteur de Typhiv. Vous le relisez avant, rien ne part tout seul."
        onClick={() => void reportAiAnswer(m.content, m.model)}>⚑ Signaler cette réponse</button>
    </div>
  );
}

/** Demande de corriger une modification qui casse la compilation. */
const brokenQuestion = (file: string, err: string) => t("Ta modification de « {file} » empêche le document de compiler : {err}. Refais-la pour qu'il compile : n'utilise que des étiquettes, images, fichiers et fonctions qui existent dans le projet.", { file, err });

/** Demande de refaire un bloc rempli à l'envers. */
const reversedQuestion = (file: string) => t("Ta modification de « {file} » est à l'envers : le nouveau texte est au-dessus de ======= et rien en dessous. Refais-la : au-dessus, le passage ACTUEL à remplacer, recopié exactement depuis le fichier ; en dessous, le nouveau texte.", { file });

/** Question « pourquoi ? » pour une modification que l'IA n'a pas justifiée. */
function whyQuestion(e: AiEdit): string {
  const first = (e.replace || e.search).split("\n").map((l) => l.trim()).find((l) => l) ?? "";
  const quote = first.length > 80 ? first.slice(0, 79) + "…" : first;
  return t("Explique en une ou deux phrases simples pourquoi tu proposes la modification de « {file} » (« {quote} »), sans refaire de bloc.", { file: e.file, quote });
}

/** Pour les tests : l'attente en cours, et une bulle de réponse seule. */
export const LiveStatusForTest = LiveStatus;
export const accessForTest = (chatId: string) => live.get(chatId)?.access;
export const swapForTest = (chatId: string) => swapModel(live.get(chatId)!);
export const AiBubbleForTest = Bubble;

const STATE_LABEL: Record<Exclude<EditState, "todo">, string> = {
  ok: "✓ Acceptée",
  no: "Refusée",
  undone: "↶ Annulée",
  missing: "Pas appliquée : le passage que l'IA veut remplacer n'existe pas tel quel dans ce fichier (elle l'a mal recopié, ou le fichier a changé). Votre fichier n'a pas été touché : demandez-lui de la refaire, ou insérez le nouveau texte vous-même.",
  ambiguous: "Le passage cité par l'IA se trouve plusieurs fois dans ce fichier : rien n'a été modifié.",
};

/** Modifications proposées : Accepter / Refuser une par une, ou tout d'un coup. */
function EditsCard({ edits, states, fixes, checks, root, chatId, index, onFix, onAsk }: { edits: AiEdit[]; states?: EditState[]; fixes?: EditFix[]; checks?: (EditCheck | undefined)[]; root: string; chatId: string; index: number; onFix?: (failed: FailedEdit[]) => void; onAsk?: (q: string) => void }) {
  const [working, setWorking] = useState(false);
  const st = (i: number): EditState => states?.[i] ?? "todo";
  const todo = edits.map((_, i) => i).filter((i) => st(i) === "todo");
  const key = (i: number) => reviewKey(chatId, index, i);
  const refuse = (i: number) => { if (!editors[root]?.aiDecide(key(i), false)) decide(root, key(i), "no"); };
  const accept = async (ids: number[]) => {
    setWorking(true);
    for (const i of ids) {
      // Affichée dans l'éditeur : appliquée sur place (Ctrl+Z l'annule) ; sinon appliquée dans le fichier.
      if (!(await mayAccept(root, key(i)))) continue; // casse la compilation d'essai et la personne a dit non
      if (getProject(root)?.active === edits[i]!.file && editors[root]?.aiDecide(key(i), true)) continue;
      const state = await applyAiEdit(root, edits[i]!);
      if (state !== "todo") decide(root, key(i), state);
    }
    setWorking(false);
  };
  const accepted = edits.map((_, i) => i).filter((i) => st(i) === "ok");
  // Encore à décider : tout ce qui est proposé ; ensuite, seulement ce qui a été accepté.
  const stat = editStat(todo.length || !accepted.length ? edits : accepted.map((i) => edits[i]!));
  const undo = async (ids: number[]) => { setWorking(true); await undoAccepted(root, chatId, index, ids).catch((e) => toast("error", errMsg(e))); setWorking(false); };
  const failed: FailedEdit[] = edits.flatMap((e, i) => { const s = st(i); return s === "missing" || s === "ambiguous" ? [{ file: e.file, search: e.search, state: s }] : []; });
  return (
    <div className="rounded-lg border border-line">
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1">
        <span className="flex-1 text-[11px]" data-summary>
          <span className="font-semibold">{todo.length || !accepted.length ? `${edits.length} modification(s) proposée(s)` : stat.files === 1 ? "1 fichier modifié" : `${stat.files} fichiers modifiés`}</span>{" "}
          <span data-no-i18n><span className="text-ok">+{stat.add}</span> <span className="text-bad">−{stat.del}</span></span>
        </span>
        {todo.length > 1 && <>
          <button className="rounded bg-acc px-1.5 py-0.5 text-[11px] text-[var(--on-acc)] disabled:opacity-50" disabled={working} onClick={() => void accept(todo)}>Tout accepter</button>
          <button className="rounded bg-raise px-1.5 py-0.5 text-[11px] hover:bg-line disabled:opacity-50" disabled={working} onClick={() => todo.forEach(refuse)}>Tout refuser</button>
        </>}
        {accepted.length > 1 && <button className="rounded bg-raise px-1.5 py-0.5 text-[11px] hover:bg-line disabled:opacity-50" data-undo-all disabled={working}
          title="Remet l'ancien texte partout où vous avez accepté une modification de cette réponse" onClick={() => void undo(accepted)}>↶ Tout annuler</button>}
      </div>
      {edits.map((e, i) => (
        <div key={i} className={cx("border-b border-line last:border-b-0", (st(i) === "no" || st(i) === "undone") && "opacity-50")}>
          <div className="flex items-center gap-1 px-2 pt-1 text-[11px]">
            <button className="min-w-0 flex-1 truncate text-left font-mono text-dim hover:text-acc hover:underline" title="Ouvrir le fichier à l'endroit de cette modification"
              onClick={() => void showEdit(root, e, key(i), st(i))}><span data-no-i18n>{e.file}{!e.search && " (+)"}</span></button>
            {st(i) === "todo" ? <>
              {hasReview(root, key(i)) && <button className="rounded px-1.5 py-0.5 text-acc hover:bg-raise" title="Montrer cette modification dans le code" onClick={() => void reveal(root, e.file, key(i))}>Voir</button>}
              <button className="rounded bg-acc px-1.5 py-0.5 text-[var(--on-acc)] disabled:opacity-50" disabled={working} onClick={() => void accept([i])}>Accepter</button>
              <button className="rounded bg-raise px-1.5 py-0.5 hover:bg-line disabled:opacity-50" disabled={working} onClick={() => refuse(i)}>Refuser</button>
            </> : (st(i) === "ok" || st(i) === "no" || st(i) === "undone") && <>
              <span className={st(i) === "ok" ? "text-ok" : "text-dim"}>{STATE_LABEL[st(i) as "ok" | "no" | "undone"]}</span>
              {st(i) === "ok" && <button className="rounded bg-raise px-1.5 py-0.5 hover:bg-line disabled:opacity-50" data-undo disabled={working} title="Remettre l'ancien texte" onClick={() => void undo([i])}>↶ Annuler</button>}
            </>}
          </div>
          {e.why
            ? <p className="px-2 pt-0.5 text-[11.5px]" data-why><span className="font-semibold">Pourquoi :</span>{" "}<span data-no-i18n>{e.why}</span></p>
            : <p className="px-2 pt-0.5 text-[11px] text-dim" data-why-missing>L'IA n'a pas expliqué cette modification.
                {onAsk && <> <button className="text-acc hover:underline" onClick={() => onAsk(whyQuestion(e))}>Lui demander pourquoi</button></>}</p>}
          {st(i) === "todo" && checks?.[i] === null && <p className="px-2 text-[11px] text-ok" data-check="ok">{todo.length > 1 ? "✓ Essai réussi : le document compile avec toutes ces modifications." : "✓ Essai réussi : le document compile avec cette modification."}</p>}
          {st(i) === "todo" && checks?.[i] === false && <p className="px-2 text-[11px] text-warn" data-check="unsure">Pas vérifiable : une erreur était déjà là avant cette modification (corrigez-la d'abord, mode 🐞), ou le document n'utilise pas ce fichier.</p>}
          {st(i) === "todo" && typeof checks?.[i] === "string" && (
            <div className="px-2 text-[11px] text-bad" data-check="fail">
              <p>{t("✗ Essai raté : avec cette modification, le document ne compile plus ({err}).", { err: checks[i]! })}</p>
              {onAsk && <button className="text-acc hover:underline" onClick={() => onAsk(brokenQuestion(e.file, checks[i] as string))}>Demander à l'IA de corriger</button>}
            </div>
          )}
          {(st(i) === "missing" || st(i) === "ambiguous") && <p className="px-2 text-[11px] text-bad">{STATE_LABEL[st(i) as "missing" | "ambiguous"]}</p>}
          {st(i) === "todo" && fixes?.filter((f) => f.edit === i).map((f) => (
            <p key={f.kind} className="px-2 text-[11px] text-warn" data-fix={f.kind}>
              {f.kind === "moved"
                ? t("↪ Placée dans ce fichier : le passage cité n'est pas dans « {from} », mais il est ici.", { from: f.from ?? "" })
                : f.kind === "swapped"
                  ? "L'IA avait mis les deux textes à l'envers : Typhiv les a remis dans le bon sens (en rouge votre texte, en vert le nouveau)."
                : f.kind === "reversed"
                ? <>{t("⚠ L'IA a rempli son bloc à l'envers : son texte sera AJOUTÉ à la fin du fichier, sans rien enlever. Si elle voulait remplacer un passage, demandez-lui de refaire.")}
                    {onAsk && <> <button className="text-acc hover:underline" onClick={() => onAsk(reversedQuestion(e.file))}>Lui demander de refaire</button></>}</>
                : t("≈ L'IA avait mal recopié le passage : Typhiv a retrouvé le plus ressemblant. La partie rouge montre le vrai texte qui sera remplacé : vérifiez avant d'accepter.")}
            </p>
          ))}
          <pre className={cx("max-h-48 cursor-pointer overflow-auto whitespace-pre-wrap break-words px-2 py-1 text-[11px] leading-snug hover:bg-raise/60", (st(i) === "missing" || st(i) === "ambiguous") && "opacity-50")} title="Ouvrir le fichier à l'endroit de cette modification"
            onClick={() => { if (!window.getSelection()?.toString()) void showEdit(root, e, key(i), st(i)); }}>
            {editLines(e).map((l, k) => (
              <div key={k} className={l.kind === "del" ? "bg-bad/15 line-through decoration-bad/60" : l.kind === "add" ? "bg-ok/15" : "text-dim"}>{l.kind === "del" ? "− " : l.kind === "add" ? "+ " : "  "}{l.text || " "}</div>
            ))}
          </pre>
          {(st(i) === "missing" || st(i) === "ambiguous") && e.replace.trim() && <div className="flex gap-1 px-2 pb-1"><InsertBtn root={root} text={usefulText(e)} /><CopyBtn text={usefulText(e)} /></div>}
        </div>
      ))}
      {failed.length > 0 && onFix && (
        <button className="w-full border-t border-line px-2 py-1 text-left text-[11px] text-acc hover:bg-raise"
          onClick={() => onFix(failed)}
          title="Renvoie à l'IA la liste des modifications ratées, avec le contenu actuel des fichiers, pour qu'elle les refasse">
          {failed.length === 1 ? "↻ Demander à l'IA de refaire cette modification" : t("↻ Demander à l'IA de refaire ces {n} modifications", { n: String(failed.length) })}
        </button>
      )}
    </div>
  );
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="rounded px-1.5 py-0.5 text-[11px] text-dim hover:bg-raise hover:text-fg"
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "Copié" : "Copier"}</button>
  );
}

function InsertBtn({ root, text }: { root: string; text: string }) {
  return (
    <button className="rounded px-1.5 py-0.5 text-[11px] text-acc hover:bg-raise" title="Insérer ce code à l'endroit du curseur dans l'éditeur"
      onClick={() => { const h = editors[root]; if (h) { h.insert(text); h.focus(); } else toast("info", "Ouvrez d'abord un fichier dans l'éditeur."); }}>Insérer au curseur</button>
  );
}

function CodeBlock({ code, root }: { code: string; root: string }) {
  return (
    <div className="overflow-hidden rounded border border-line">
      <pre className="max-h-64 overflow-auto bg-raise p-2 text-[11px] leading-snug">{code}</pre>
      <div className="flex gap-1 border-t border-line px-1 py-0.5">
        <InsertBtn root={root} text={code} />
        <CopyBtn text={code} />
      </div>
    </div>
  );
}
