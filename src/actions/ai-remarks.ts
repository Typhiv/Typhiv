// Relecture de tout le document par l'IA : phrases incompréhensibles, passages hors contexte, soucis de logique, contradictions.
// Elle laisse des remarques, comme un collègue ; rien ne change dans le texte sans « Accepter ».
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { api, errMsg } from "../api";
import { currentLang, t } from "../i18n";
import { aiConfig, otherModel, pickedFiles, scopeOf, siblingModel } from "../lib/ai";
import { makeTrial } from "../lib/ai-check";
import { onAiLive } from "../lib/ai-live";
import { race, RELAY } from "../lib/ai-relay";
import { cutParts, findExcerpt, FORMAT_AGAIN, isAiRemark, loadRemarks, parseRemarks, partMessage, PART_MAX, PART_MAX_LOCAL, remarkId, sameAs, saveRemarks, usableFix, type AiRemark, type Piece, type RawRemark } from "../lib/ai-remarks";
import { passageAt, placeSuggestion } from "../lib/suggestions";
import { askConfirm, getProject, toast, useStore, type ReviewRun } from "../store";
import { refuseIfReadOnly } from "./access";
import { compileTarget } from "./compile";
import { forgetAiRemarks, showAiRemarks, textOf } from "./suggestions";

type Zone = { from: number; to: number };
interface Job { parts: Piece[][]; next: number; texts: Record<string, string>; zones: Record<string, Zone[] | null>; outline: string[]; summaries: string[]; model: string }
/** Relecture en cours ou arrêtée en route, par projet (pour « Continuer »). */
const jobs = new Map<string, Job>();
const running = new Map<string, { id: string; calls: Set<string> }>();
let count = 0;

const setRun = (root: string, run: ReviewRun | null) => useStore.setState((s) => {
  const { [root]: _old, ...rest } = s.aiReview;
  return { aiReview: run ? { ...rest, [root]: run } : rest };
});
const unsavedOf = (root: string) => {
  const p = getProject(root);
  return p ? Object.fromEntries(Object.entries(p.buffers).filter(([k, v]) => p.saved[k] !== v)) : {};
};

/** Fichiers à relire, dans l'ordre du document, parmi ceux que l'utilisateur laisse lire à l'IA. */
async function filesToRead(root: string): Promise<{ files: string[]; outline: string[] }> {
  const p = getProject(root)!, prefs = useStore.getState().settings.prefs, scope = scopeOf(prefs);
  const all = p.tree.filter((x) => !x.is_dir && /\.typ$/i.test(x.path)).map((x) => x.path);
  const main = compileTarget(p) ?? p.main, unsaved = unsavedOf(root);
  const heads = main ? await api.outlineDocument(root, main, unsaved).catch(() => []) ?? [] : [];
  let files: string[];
  if (scope === "file") files = all.filter((f) => f === p.active);
  else if (scope === "tabs") files = all.filter((f) => p.tabs.includes(f));
  else if (scope === "picked") { const ok = pickedFiles(prefs, root, all); files = all.filter((f) => ok.includes(f)); }
  else {
    // Tout le projet : seulement ce que le document utilise (pas les modèles ni les essais qui traînent dans le dossier).
    const used = main ? (await api.checkCompile({ root, main, overlay: unsaved }).catch(() => null))?.files ?? [] : [];
    const doc = new Set([...(main ? [main] : []), ...used, ...heads.map((h) => h.file)]);
    files = doc.size > 1 || main ? all.filter((f) => doc.has(f)) : all;
  }
  const order = [...new Set(heads.map((h) => h.file))];
  const rank = (f: string) => { const i = order.indexOf(f); return i < 0 ? order.length : i; };
  files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  // Plan : seulement les titres des fichiers permis.
  return { files, outline: heads.filter((h) => files.includes(h.file)).map((h) => `${"  ".repeat(h.level - 1)}- ${h.title}`) };
}

/** Moins de lettres que cela : un fichier de réglages, sans texte à relire. */
const PROSE_MIN = 40;

/** Bouton « Relire tout le document » : dit ce qui sera envoyé, puis relit partie par partie. */
export async function startAiReview(root: string) {
  const s = useStore.getState(), prefs = s.settings.prefs, cfg = aiConfig(prefs, root);
  if (!cfg.enabled) return toast("info", "L'assistant IA est désactivé : activez-le dans Réglages → Assistant IA.");
  if (!getProject(root) || running.has(root) || refuseIfReadOnly(root)) return;
  if (cfg.preset.kind === "web") return toast("info", "La relecture du document ne marche pas en copier-coller : choisissez un autre service dans l'assistant IA.");
  if (!s.online && !cfg.preset.offline) return toast("info", "Vous êtes hors ligne : ce service d'IA a besoin d'internet. (Ollama et LM Studio, eux, fonctionnent hors ligne.)");
  if (scopeOf(prefs) === "none") return toast("info", "L'IA ne lit aucun fichier : changez ce choix sous la question, dans l'assistant IA.");
  const { files, outline } = await filesToRead(root);
  const texts: Record<string, string> = {}, zones: Record<string, Zone[] | null> = {};
  await Promise.all(files.map(async (f) => {
    const text = await textOf(root, f);
    if (!text?.trim()) return;
    const ranges = (await api.spellZones(text).catch(() => null))?.ranges;
    if (Array.isArray(ranges) && ranges.reduce((n, r) => n + r.to - r.from, 0) < PROSE_MIN) return;
    texts[f] = text;
    zones[f] = Array.isArray(ranges) ? ranges : null;
  }));
  const kept = files.filter((f) => f in texts);
  if (!kept.length) return toast("info", "Aucun texte à relire dans les fichiers que l'IA a le droit de lire.");
  const parts = cutParts(kept.map((file) => ({ file, text: texts[file]! })), cfg.preset.kind === "ollama" ? PART_MAX_LOCAL : PART_MAX);
  const tokens = Math.max(1, Math.round((kept.reduce((n, f) => n + texts[f]!.length, 0) / 3.5 + parts.length * 1200) / 1000));
  const ok = await askConfirm({
    title: "Faire relire par l'IA",
    message: t("L'IA cherche les phrases incompréhensibles, les passages hors contexte, les soucis de logique et les contradictions. Votre texte ne change pas : vous acceptez ou refusez chaque remarque.") + "\n\n"
      + t(cfg.preset.offline ? "Lu sur votre ordinateur par {service} : {files} ({parts} demande(s))." : "Envoyé à {service} : {files} (environ {tokens} 000 jetons, {parts} demande(s)).", {
        service: cfg.preset.label, tokens, parts: parts.length, files: kept.slice(0, 6).join(", ") + (kept.length > 6 ? ` + ${kept.length - 6}` : ""),
      }),
    confirm: "Relire",
  });
  if (!ok || !getProject(root) || running.has(root)) return;
  jobs.set(root, { parts, next: 0, texts, zones, outline, summaries: [], model: cfg.model });
  // Vieilles remarques dont le passage a disparu : elles ne servent plus.
  const old = loadRemarks(root).list, gone: string[] = [];
  for (const r of old) { const text = await textOf(root, r.file); if (text === null || typeof placeSuggestion(text, r) === "string") gone.push(r.id); }
  if (gone.length) forgetAiRemarks(root, gone);
  setRun(root, { state: "running", part: 1, total: parts.length, found: 0, dropped: 0, since: Date.now() });
  await work(root);
}

/** Reprend une relecture arrêtée (ou coupée par une panne) là où elle en était. */
export async function continueAiReview(root: string) {
  const job = jobs.get(root), run = useStore.getState().aiReview[root];
  if (!job || !run || running.has(root)) return;
  const cfg = aiConfig(useStore.getState().settings.prefs, root);
  if (cfg.preset.kind === "web") return toast("info", "La relecture du document ne marche pas en copier-coller : choisissez un autre service dans l'assistant IA.");
  job.model = cfg.model; // l'utilisateur a pu changer de service entre-temps
  setRun(root, { ...run, state: "running", error: undefined, since: Date.now() });
  await work(root);
}

/** Arrête la relecture ; les remarques déjà trouvées restent. */
export function stopAiReview(root: string) {
  const r = running.get(root), run = useStore.getState().aiReview[root];
  running.delete(root);
  for (const id of r?.calls ?? []) void api.aiStop(id).catch(() => {});
  if (run?.state === "running") setRun(root, { ...run, state: "stopped" });
}

/** Ferme le message de fin. */
export function closeAiReview(root: string) {
  if (running.has(root)) return;
  jobs.delete(root);
  setRun(root, null);
}

async function work(root: string) {
  const job = jobs.get(root)!;
  const me = { id: `relecture-${Date.now()}-${++count}`, calls: new Set<string>() };
  running.set(root, me);
  const alive = () => running.get(root) === me;
  const run = () => useStore.getState().aiReview[root]!;
  try {
    for (; job.next < job.parts.length; job.next++) {
      setRun(root, { ...run(), part: job.next + 1, since: Date.now() });
      const out = await readPart(root, job, me, alive);
      if (!alive()) return;
      if (!getProject(root)) { running.delete(root); jobs.delete(root); return setRun(root, null); } // projet fermé entre-temps
      job.summaries[job.next] = out.summary;
      setRun(root, { ...run(), dropped: run().dropped + out.dropped });
    }
    jobs.delete(root);
    const n = run().found;
    setRun(root, { ...run(), state: "done" });
    toast("success", n ? t("Relecture terminée : {n} remarque(s) dans le panneau Commentaires.", { n }) : t("Relecture terminée : l'IA n'a rien trouvé à signaler."));
  } catch (e) {
    if (!alive()) return;
    setRun(root, getProject(root) ? { ...run(), state: "failed", error: errMsg(e) } : null);
    void api.logEvent("ERREUR", `Relecture IA, partie ${job.next + 1} : ${errMsg(e)}`).catch(() => {});
  } finally {
    if (alive()) running.delete(root);
  }
}

type Msg = { role: string; content: string };

/** Une demande. Service surchargé ou en panne : l'autre modèle du même service, puis deux pauses. Jamais deux demandes en même temps. */
async function askModel(root: string, job: Job, me: { id: string; calls: Set<string> }, alive: () => boolean, messages: Msg[], onText: (soFar: string) => void): Promise<string> {
  // Texte reçu jusqu'ici, par appel (un deuxième essai recommence le sien à zéro).
  const written = new Map<string, string>();
  const quiet = onAiLive((e) => {
    if (!me.calls.has(e.id) || !alive()) return;
    if (e.kind === "start") written.set(e.id, "");
    else if (e.kind === "text") { const s = (written.get(e.id) ?? "") + e.text; written.set(e.id, s); onText(s); }
  });
  try { return await ask(root, job, me, alive, messages); } finally { quiet(); }
}

async function ask(root: string, job: Job, me: { id: string; calls: Set<string> }, alive: () => boolean, messages: Msg[]): Promise<string> {
  const cfg = aiConfig(useStore.getState().settings.prefs, root), { preset } = cfg;
  for (let n = 0; ; n++) {
    try {
      const got = await race<string>({
        model: job.model, other: siblingModel(preset, job.model), alive, early: false,
        newId: () => `${me.id}-${++count}`,
        call: (model, requestId) => {
          me.calls.add(requestId);
          return api.aiChat({
            provider: preset.id, kind: preset.kind === "web" ? "openai" : preset.kind, base: cfg.base || null, model, lang: currentLang(), scope: "none", rootPath: root,
            main: null, active: null, line: null, problems: null, unsaved: unsavedOf(root), messages, review: true, requestId,
          }).finally(() => me.calls.delete(requestId));
        },
        stop: (id) => void api.aiStop(id).catch(() => {}),
        helps: (e) => otherModel(preset, job.model, errMsg(e)) !== null,
      }).result;
      job.model = got.model;
      return got.value;
    } catch (e) {
      const pause = RELAY.pauses[n];
      if (pause === undefined || !/HTTP 5\d\d /.test(errMsg(e)) || !alive()) throw e;
      await new Promise((ok) => setTimeout(ok, pause));
      if (!alive()) throw e;
    }
  }
}

/**
 * Relit une partie : remarques dont le passage est retrouvé, et corrections qui compilent. Chaque remarque est montrée dès qu'elle est
 * écrite en entier (réponse en direct) ; à la fin, la réponse complète est relue, et seules celles qui manquent sont ajoutées.
 */
async function readPart(root: string, job: Job, me: { id: string; calls: Set<string> }, alive: () => boolean): Promise<{ summary: string; dropped: number }> {
  const pieces = job.parts[job.next]!, last = job.parts[job.next - 1]?.at(-1);
  const question: Msg = { role: "user", content: partMessage({
    n: job.next + 1, total: job.parts.length, pieces, texts: job.texts, outline: job.outline, before: job.summaries,
    tail: last ? job.texts[last.file]!.slice(Math.max(last.from, last.to - 400), last.to).trim() : "",
  }) };
  const found: Found[] = [], seen = new Set<string>();
  let dropped = 0, latest: string | null = null, busy: Promise<void> | null = null;
  const take = async (raws: RawRemark[]) => {
    const key = (r: RawRemark) => `${r.kind}|${r.excerpt}`;
    const fresh = raws.filter((r) => !seen.has(key(r)) && !!seen.add(key(r)));
    if (!fresh.length) return;
    try { dropped += await place(root, job, pieces, fresh, found, alive); }
    catch (e) { fresh.forEach((r) => seen.delete(key(r))); throw e; } // reprises avec la réponse complète
  };
  // Une remarque à la fois : pendant un essai de compilation, l'IA continue d'écrire, et seul le dernier état compte.
  const onText = (soFar: string) => {
    latest = soFar;
    busy ??= (async () => {
      try { while (latest !== null && alive()) { const s = latest; latest = null; await take(parseRemarks(s, true).remarks); } }
      catch { /* la réponse complète sera relue à la fin */ } finally { busy = null; }
    })();
  };
  let reply = await askModel(root, job, me, alive, [question], onText);
  let said = parseRemarks(reply);
  if (!said.ok && alive()) {
    reply = await askModel(root, job, me, alive, [question, { role: "assistant", content: reply.slice(0, 6000) || "…" }, { role: "user", content: FORMAT_AGAIN }], onText);
    said = parseRemarks(reply);
    if (!said.ok) throw new Error(t("Ce modèle n'a pas su répondre dans la forme demandée. Essayez un autre modèle (Réglages → Assistant IA), puis « Continuer »."));
  }
  latest = null;
  if (busy) await (busy as Promise<void>);
  if (alive()) await take(said.remarks);
  return { summary: said.summary, dropped };
}

/** `orig` : place dans le texte envoyé à l'IA (elle ne bouge pas) ; `at` : place dans le texte d'aujourd'hui. */
interface Found { r: AiRemark; orig: { file: string } & Zone; at: Zone; text: string }

/** Retrouve le passage de ces remarques, essaie leurs corrections, puis les montre. Renvoie le nombre de remarques écartées. */
async function place(root: string, job: Job, pieces: Piece[], raws: RawRemark[], found: Found[], alive: () => boolean): Promise<number> {
  const kept = loadRemarks(root), known = new Set([...kept.list.map(sameAs), ...kept.no, ...found.map((x) => sameAs(x.r))]);
  const added: Found[] = [];
  let dropped = 0;
  for (const raw of raws) {
    const at = findExcerpt(job.texts, pieces, raw.excerpt), file = at?.file;
    // Introuvable, à deux endroits, ou dans du code : l'IA a inventé ou mal recopié, on ne devine pas.
    const zones = file ? job.zones[file] : null;
    if (!file || !at || (zones && !zones.some((z) => z.from < at.to && z.to > at.from))) { dropped++; continue; }
    const was = job.texts[file]!, before = was.slice(at.from, at.to);
    // Texte retouché pendant la relecture : la remarque vise le texte d'aujourd'hui, ou disparaît.
    const p = passageAt(was, at.from, at.to)!, now = await textOf(root, file);
    const here = now === null ? "missing" : placeSuggestion(now, { before, after: before, pre: p.pre, post: p.post });
    if (typeof here === "string") continue;
    const r: AiRemark = { id: remarkId(crypto.randomUUID()), file, before, after: before, pre: p.pre, post: p.post, note: raw.problem, author: "IA", login: "", date: new Date().toISOString(), kind: raw.kind, model: job.model };
    if (known.has(sameAs(r))) continue;
    known.add(sameAs(r));
    const fix = usableFix(before, raw.fix);
    // Deux corrections ne se disputent jamais les mêmes mots (comparés dans le texte envoyé : celui d'aujourd'hui a pu bouger).
    if (fix !== null && ![...found, ...added].some((x) => x.orig.file === file && x.r.after !== x.r.before && x.orig.from < at.to && x.orig.to > at.from)) r.after = fix;
    added.push({ r, orig: at, at: here, text: now! });
  }
  await keepCompiling(root, added);
  if (!added.length || !alive() || !getProject(root)) return dropped;
  found.push(...added);
  showAiRemarks(root, added.map((x) => x.r));
  const run = useStore.getState().aiReview[root];
  if (run) setRun(root, { ...run, found: run.found + added.length });
  return dropped;
}

/** Une correction montrée doit compiler : sinon il ne reste que la remarque. Toutes ensemble d'abord (une compilation suffit presque toujours). */
async function keepCompiling(root: string, found: Found[]) {
  const fixes = found.filter((x) => x.r.after !== x.r.before), p = getProject(root);
  if (!fixes.length || !p) return;
  const trial = makeTrial({ root, main: compileTarget(p) ?? p.main ?? fixes[0]!.r.file, unsaved: unsavedOf(root), compile: (req) => api.checkCompile(req) });
  const apply = (list: typeof fixes) => {
    const out: Record<string, string> = {};
    for (const x of [...list].sort((a, b) => b.at.from - a.at.from)) { const cur = out[x.r.file] ?? x.text; out[x.r.file] = cur.slice(0, x.at.from) + x.r.after + cur.slice(x.at.to); }
    return out;
  };
  const good = (list: typeof fixes) => trial(apply(list)).then((v) => !v.errors.length, () => false);
  if (await good(fixes)) return;
  for (const x of fixes) if (fixes.length === 1 || !(await good([x]))) x.r.after = x.r.before;
}

/** Retire toutes les remarques de l'IA (sans les retenir comme refusées : une nouvelle relecture peut les redonner). */
export function clearAiRemarks(root: string) {
  const before = loadRemarks(root);
  const ids = (useStore.getState().suggestions[root] ?? []).filter(isAiRemark).map((s) => s.id);
  forgetAiRemarks(root, ids);
  toast("info", t("{n} remarque(s) retirée(s)", { n: ids.length }), { label: "Annuler", run: () => { saveRemarks(root, { ...before, list: [] }); showAiRemarks(root, before.list); } });
}
