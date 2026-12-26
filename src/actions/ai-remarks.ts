// Review of the whole document by the AI: incomprehensible sentences, out-of-context passages, logic issues, contradictions.
// It leaves remarks, like a colleague; nothing changes in the text without "Accept".
// (Part of src/actions.ts: components always import from "../actions".)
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
/** Review in progress or stopped midway, by project (for "Continue"). */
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

/** Files to review, in document order, among those the user lets the AI read. */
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
    // Whole project: only what the document uses (not the templates or trials lying around in the folder).
    const used = main ? (await api.checkCompile({ root, main, overlay: unsaved }).catch(() => null))?.files ?? [] : [];
    const doc = new Set([...(main ? [main] : []), ...used, ...heads.map((h) => h.file)]);
    files = doc.size > 1 || main ? all.filter((f) => doc.has(f)) : all;
  }
  const order = [...new Set(heads.map((h) => h.file))];
  const rank = (f: string) => { const i = order.indexOf(f); return i < 0 ? order.length : i; };
  files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  // Outline: only the headings of allowed files.
  return { files, outline: heads.filter((h) => files.includes(h.file)).map((h) => `${"  ".repeat(h.level - 1)}- ${h.title}`) };
}

/** Fewer letters than this: a settings file, with no text to review. */
const PROSE_MIN = 40;

/** "Review the whole document" button: says what will be sent, then reviews part by part. */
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
  // Old remarks whose passage has disappeared: they are no longer useful.
  const old = loadRemarks(root).list, gone: string[] = [];
  for (const r of old) { const text = await textOf(root, r.file); if (text === null || typeof placeSuggestion(text, r) === "string") gone.push(r.id); }
  if (gone.length) forgetAiRemarks(root, gone);
  setRun(root, { state: "running", part: 1, total: parts.length, found: 0, dropped: 0, since: Date.now() });
  await work(root);
}

/** Resumes a review that was stopped (or cut by a failure) where it left off. */
export async function continueAiReview(root: string) {
  const job = jobs.get(root), run = useStore.getState().aiReview[root];
  if (!job || !run || running.has(root)) return;
  const cfg = aiConfig(useStore.getState().settings.prefs, root);
  if (cfg.preset.kind === "web") return toast("info", "La relecture du document ne marche pas en copier-coller : choisissez un autre service dans l'assistant IA.");
  job.model = cfg.model; // the user may have changed service in the meantime
  setRun(root, { ...run, state: "running", error: undefined, since: Date.now() });
  await work(root);
}

/** Stops the review; the remarks already found stay. */
export function stopAiReview(root: string) {
  const r = running.get(root), run = useStore.getState().aiReview[root];
  running.delete(root);
  for (const id of r?.calls ?? []) void api.aiStop(id).catch(() => {});
  if (run?.state === "running") setRun(root, { ...run, state: "stopped" });
}

/** Closes the final message. */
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
      if (!getProject(root)) { running.delete(root); jobs.delete(root); return setRun(root, null); } // project closed in the meantime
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

/** One request. Service overloaded or down: the same service's other model, then two pauses. Never two requests at the same time. */
async function askModel(root: string, job: Job, me: { id: string; calls: Set<string> }, alive: () => boolean, messages: Msg[], onText: (soFar: string) => void): Promise<string> {
  // Text received so far, by call (a second attempt starts its own from zero).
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
 * Reviews a part: remarks whose passage is found, and corrections that compile. Each remark is shown as soon as it is
 * fully written (live answer); at the end, the complete answer is read again, and only the missing ones are added.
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
    catch (e) { fresh.forEach((r) => seen.delete(key(r))); throw e; } // taken up with the complete answer
  };
  // One remark at a time: during a trial compilation, the AI keeps writing, and only the last state counts.
  const onText = (soFar: string) => {
    latest = soFar;
    busy ??= (async () => {
      try { while (latest !== null && alive()) { const s = latest; latest = null; await take(parseRemarks(s, true).remarks); } }
      catch { /* the complete answer will be read again at the end */ } finally { busy = null; }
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

/** `orig`: position in the text sent to the AI (it does not move); `at`: position in today's text. */
interface Found { r: AiRemark; orig: { file: string } & Zone; at: Zone; text: string }

/** Finds the passage of these remarks, tries their corrections, then shows them. Returns the number of remarks dropped. */
async function place(root: string, job: Job, pieces: Piece[], raws: RawRemark[], found: Found[], alive: () => boolean): Promise<number> {
  const kept = loadRemarks(root), known = new Set([...kept.list.map(sameAs), ...kept.no, ...found.map((x) => sameAs(x.r))]);
  const added: Found[] = [];
  let dropped = 0;
  for (const raw of raws) {
    const at = findExcerpt(job.texts, pieces, raw.excerpt), file = at?.file;
    // Not found, in two places, or in code: the AI made it up or copied it wrongly, we do not guess.
    const zones = file ? job.zones[file] : null;
    if (!file || !at || (zones && !zones.some((z) => z.from < at.to && z.to > at.from))) { dropped++; continue; }
    const was = job.texts[file]!, before = was.slice(at.from, at.to);
    // Text edited during the review: the remark targets today's text, or disappears.
    const p = passageAt(was, at.from, at.to)!, now = await textOf(root, file);
    const here = now === null ? "missing" : placeSuggestion(now, { before, after: before, pre: p.pre, post: p.post });
    if (typeof here === "string") continue;
    const r: AiRemark = { id: remarkId(crypto.randomUUID()), file, before, after: before, pre: p.pre, post: p.post, note: raw.problem, author: "IA", login: "", date: new Date().toISOString(), kind: raw.kind, model: job.model };
    if (known.has(sameAs(r))) continue;
    known.add(sameAs(r));
    const fix = usableFix(before, raw.fix);
    // Two corrections never compete for the same words (compared in the text sent: today's may have moved).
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

/** A correction shown must compile: otherwise only the remark stays. All together first (one compilation is almost always enough). */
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

/** Removes all the AI's remarks (without remembering them as rejected: a new review may give them again). */
export function clearAiRemarks(root: string) {
  const before = loadRemarks(root);
  const ids = (useStore.getState().suggestions[root] ?? []).filter(isAiRemark).map((s) => s.id);
  forgetAiRemarks(root, ids);
  toast("info", t("{n} remarque(s) retirée(s)", { n: ids.length }), { label: "Annuler", run: () => { saveRemarks(root, { ...before, list: [] }); showAiRemarks(root, before.list); } });
}
