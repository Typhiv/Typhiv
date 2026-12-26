// Git: status, versions, push and pull, tags, going back, merge conflicts.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, errMsg, type Choice } from "../api";
import { t } from "../i18n";
import { withoutTeamNotices } from "../lib/notices";
import { isReadOnly } from "../lib/readonly";
import { askConfirm, getProject, toast, updateProject, useStore, type ChoiceDraft } from "../store";
import { explainPullConflict } from "./access";
import { guard, requireOnline } from "./base";
import { checkTabs } from "./disk";
import { saveAll, reloadAll, whileHeld } from "./files";

// ───────────────────────── Git ─────────────────────────

export async function refreshGit(root: string) {
  const p = getProject(root);
  if (!p) return;
  try {
    const git = await api.gitStatus(root);
    const log = git.is_repo ? await api.gitLog(root, 100) : [];
    updateProject(root, { git, log });
    // Git reports a change: the file's tab must show that version.
    void checkTabs(root, git.files.filter((f) => f.worktree !== "D" && f.index !== "D").map((f) => f.path));
    const conflicted = git.files.filter((f) => f.conflicted);
    if (git.in_merge && conflicted.length && !getProject(root)?.conflict) await loadConflicts(root);
  } catch (e) {
    updateProject(root, { git: null, log: [] });
    if (useStore.getState().info?.git) toast("error", errMsg(e));
  }
}

export async function gitInit(root: string) {
  if (await guard(async () => { await api.gitInit(root); return true; })) {
    await refreshGit(root);
    toast("success", "Dépôt Git créé");
  }
}

export async function gitStage(root: string, paths: string[]) {
  await saveAll(root);
  if (await guard(async () => { await api.gitStage(root, paths); return true; })) await refreshGit(root);
}
/** Large files already reported during this session: an automatic task does not repeat it every ten minutes. */
const saidTooBig = new Set<string>();

/**
 * Stages everything that changed. Files over 100 MB, which GitHub would refuse, stay out of versions: we
 * say so (each time if `always`, otherwise once per file). Returns `true` if there is something left to save.
 */
export async function stageAll(root: string, always = false, changed?: string[]): Promise<boolean> {
  const big = (await api.gitStageAll(root)) ?? [];
  for (const f of big) {
    const key = `${root}\n${f}`;
    if (!always && saidTooBig.has(key)) continue;
    saidTooBig.add(key);
    toast("info", t("« {f} » dépasse 100 Mo : GitHub le refuserait. Il reste dans votre dossier, mais n'entre pas dans vos versions : vos collègues ne le recevront pas.", { f }));
  }
  return !big.length || !changed || changed.some((f) => !big.includes(f));
}

/** GitHub refuses the push because of a large file: sentence written by the engine (git.rs), with the button it announces. */
export function toastGitError(root: string, e: unknown) {
  const text = errMsg(e);
  const label = "Réparer l'envoi";
  toast("error", text, text.includes(`« ${label} »`) ? { label, run: () => void repairPush(root) } : undefined);
}

/** Removes from versions not sent yet the files too large for GitHub, then pushes again. */
export async function repairPush(root: string) {
  const ok = await askConfirm({
    title: "Réparer l'envoi",
    message: "Les fichiers de plus de 100 Mo seront retirés de vos versions pas encore envoyées. Ils restent dans votre dossier, et toutes vos versions sont gardées (titres, dates, autres fichiers). Vos collègues ne recevront pas ces fichiers.",
    confirm: "Réparer et envoyer",
  });
  if (!ok) return;
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés.");
  const r = await guard(() => api.gitRepairPush(root));
  if (!r) return;
  await refreshGit(root);
  if (!r.files.length) return toast("info", "Aucun fichier de plus de 100 Mo dans les versions à envoyer : rien n'a été changé.");
  toast("success", t("Réparé : {files} retiré des versions, mais toujours dans votre dossier.", { files: r.files.join(", ") }));
  if (getProject(root)?.git?.has_remote && useStore.getState().online) await gitPush(root, { auto: true, retry: true });
}

export async function gitStageAll(root: string) {
  await saveAll(root);
  if (await guard(async () => { await stageAll(root, true); return true; })) await refreshGit(root);
}
export async function gitUnstage(root: string, paths: string[]) {
  if (await guard(async () => { await api.gitUnstage(root, paths); return true; })) await refreshGit(root);
}
export async function gitDiscard(root: string, path: string) {
  const ok = await askConfirm({ title: "Annuler les modifications", message: `Les modifications de « ${path} » seront perdues définitivement.`, confirm: "Annuler les modifications", danger: true });
  if (!ok) return;
  await saveAll(root);
  if (await guard(async () => { await api.gitDiscard(root, path); return true; })) await reloadAll(root);
}

/** Number of current compilation errors of the project (0 if not compiled yet). */
export function compileErrorCount(root: string): number {
  const c = getProject(root)?.compile;
  return c ? c.diagnostics.filter((d) => d.severity === "error").length : 0;
}

/**
 * Before saving or pushing a version at the user's request: if the document does not compile,
 * we ask whether they are sure (colleagues would get a broken document). Never for automatic versions.
 */
export async function okDespiteErrors(root: string, what: "save" | "send"): Promise<boolean> {
  const n = compileErrorCount(root);
  if (!n) return true;
  return askConfirm({
    title: "Le document ne compile pas",
    message: what === "save"
      ? t("Le document contient {n} erreur(s) : le PDF ne peut pas être produit. Êtes-vous sûr de vouloir enregistrer cette version quand même ?", { n })
      : t("Le document contient {n} erreur(s) : le PDF ne peut pas être produit, et vos collègues récupéreront un document qui ne compile pas. Êtes-vous sûr de vouloir l'envoyer quand même ?", { n }),
    confirm: what === "save" ? "Enregistrer quand même" : "Envoyer quand même",
  });
}

export async function gitCommit(root: string, subject: string, body = "", exclude: string[] = [], confirmErrors = true): Promise<boolean> {
  if (confirmErrors && !(await okDespiteErrors(root, "save"))) return false;
  if (!(await saveAll(root))) {
    toast("error", "Certains fichiers n'ont pas pu être enregistrés : la version n'a pas été créée.");
    return false;
  }
  const g = getProject(root)?.git;
  if (g?.identity_missing) {
    useStore.setState({ modal: { type: "identity", then: () => void gitCommit(root, subject, body, exclude, false) } });
    return false;
  }
  const sha = await guard(async () => {
    // Everything that changed is included, except the files the user unticked.
    const changed = getProject(root)?.git?.files.map((f) => f.path).filter((f) => !exclude.includes(f));
    if (!(await stageAll(root, true, changed))) return ""; // only files that are too large: it is said, nothing to save
    if (exclude.length) await api.gitUnstage(root, exclude);
    return api.gitCommit(root, subject, body);
  });
  if (sha === "") await refreshGit(root);
  if (!sha) return false;
  toast("success", `Version enregistrée (${sha})`);
  await refreshGit(root);
  return true;
}

export async function setIdentity(root: string, name: string, email: string) {
  return guard(async () => { await api.gitSetIdentity(root, name, email); await refreshGit(root); return true; });
}

/**
 * Pulls others' work without losing anything typed meanwhile: the download (sometimes long)
 * first, then, with saves on hold, the merge and the re-reading of open files.
 * `before`: to do right before the merge (put into a version what was just saved, otherwise Git refuses it).
 */
export async function receive(root: string, before?: () => Promise<void>) {
  await api.gitFetch(root);
  return whileHeld(root, async () => {
    await before?.();
    const out = await api.gitPull(root, true);
    if (!out.up_to_date || out.conflicts.length) await reloadAll(root, { conflicts: out.conflicts });
    return out;
  });
}

/** Returns `true` if the changes were pulled without conflict. */
export async function gitPull(root: string, silent = false): Promise<boolean> {
  if (!requireOnline(silent)) return false;
  // A file the disk refuses to save: the pull could change it and the typing would be lost.
  if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés : la récupération est reportée pour ne rien perdre."); return false; }
  const out = await guard(() => receive(root));
  if (!out) return false;
  if (out.conflicts.length && isReadOnly(root)) {
    // Impossible to choose between two texts in a project that cannot be modified: we go back to how it was.
    await guard(async () => { await api.gitAbortMerge(root); return true; });
    await reloadAll(root);
    explainPullConflict(root);
    return false;
  }
  if (out.conflicts.length) {
    toast("error", out.message);
    await loadConflicts(root, out.conflicts);
    return false;
  }
  if (!silent || !out.up_to_date) toast("success", out.message);
  // Pulled: this project's "new version" and "new claim" announcements are no longer useful.
  useStore.setState((s) => ({ notices: withoutTeamNotices(s.notices, root) }));
  if (out.up_to_date) await refreshGit(root);
  return true;
}

/** GitHub refused the push because a colleague just pushed (between our pull and our push). */
export const isBehindError = (e: unknown) => /non-fast-forward|fetch first|Updates were rejected|cannot lock ref|failed to update ref|stale info/i.test(errMsg(e));

/**
 * Pushes; if a colleague pushed just before, pulls their changes and starts again (3 attempts at most).
 * Returns the files in conflict (none: it is sent). To be called only with files saved.
 */
export async function pushAfterOthers(root: string, before?: () => Promise<void>): Promise<string[]> {
  for (let left = 2; ; left--) {
    try { await api.gitPush(root); return []; }
    catch (e) {
      if (left === 0 || !isBehindError(e)) throw e;
      const pulled = await receive(root, before);
      if (pulled.conflicts.length) return pulled.conflicts;
    }
  }
}

/** `auto`: push started by Typhiv itself (automatic synchronisation): no question must pop up. */
export async function gitPush(root: string, opts: { auto?: boolean; retry?: boolean } = {}) {
  if (!requireOnline()) return;
  if (!opts.auto && !(await okDespiteErrors(root, "send"))) return;
  await saveAll(root);
  const g = getProject(root)?.git;
  if (g && !g.has_remote) {
    useStore.setState({ panel: "share" });
    return toast("info", "Ce dossier n'est pas encore relié à GitHub : publiez-le depuis le panneau Partage.");
  }
  let conflicts: string[] | undefined;
  try {
    if (opts.retry) conflicts = await pushAfterOthers(root);
    else { await api.gitPush(root); conflicts = []; }
  } catch (e) { toastGitError(root, e); }
  if (conflicts?.length) {
    toast("error", t("{n} fichier(s) en conflit à résoudre", { n: conflicts.length }));
    return loadConflicts(root, conflicts);
  }
  if (conflicts) toast("success", "Envoyé vers le dépôt distant");
  await refreshGit(root);
}

export async function gitSync(root: string, opts: { auto?: boolean } = {}) {
  if (!requireOnline()) return;
  // Pull impossible (conflict, network, unsaved file): no push, it would be refused or incomplete.
  if (!(await gitPull(root, true))) return;
  const p = getProject(root);
  if ((p?.git?.ahead ?? 0) > 0 && !isReadOnly(root)) await gitPush(root, { ...opts, retry: true });
}

export async function backupNow(root: string) {
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés.");
  try {
    const b = await api.backupNow(root);
    toast("success", b ? "Sauvegarde créée" : "Rien n'a changé depuis la dernière sauvegarde");
  } catch (e) { toast("error", errMsg(e)); }
}

export async function backupRestore(root: string, id: string, when: string) {
  const ok = await askConfirm({
    title: "Restaurer cette sauvegarde",
    message: `Le projet sera remis dans l'état du ${when}. L'état actuel est d'abord sauvegardé : vous pourrez revenir en arrière depuis cette même liste.`,
    confirm: "Restaurer",
  });
  if (!ok) return false;
  if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés : la restauration est annulée."); return false; }
  try {
    await api.backupRestore(root, id);
    await reloadAll(root);
    toast("success", "Sauvegarde restaurée");
    return true;
  } catch (e) { toast("error", errMsg(e)); return false; }
}

export async function gitRestoreVersion(root: string, hash: string, short: string, subject: string) {
  const dirty = (getProject(root)?.git?.files.length ?? 0) > 0;
  const ok = await askConfirm({
    title: "Revenir à cette version",
    message:
      `Les fichiers seront remis dans l'état de « ${subject} » (${short}). L'historique n'est pas effacé : une nouvelle version « Retour à… » est créée, vous pourrez revenir en arrière.` +
      (dirty ? " Vos modifications en cours seront d'abord enregistrées dans une version de sauvegarde, rien ne sera perdu." : ""),
    confirm: "Revenir à cette version",
  });
  if (!ok) return;
  if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés : la restauration est annulée.");
  if (getProject(root)?.git?.identity_missing) {
    useStore.setState({ modal: { type: "identity", then: () => void gitRestoreVersion(root, hash, short, subject) } });
    return;
  }
  const done = await guard(async () => {
    if (dirty) {
      if (await stageAll(root, true, getProject(root)?.git?.files.map((f) => f.path))) await api.gitCommit(root, "Sauvegarde avant retour en arrière", `Version enregistrée automatiquement avant de revenir à « ${subject} » (${short}).`);
    }
    await api.gitRestoreVersion(root, hash, false);
    await api.gitCommit(root, `Retour à « ${subject} »`, `Retour à la version ${short}.`);
    return true;
  });
  if (done) {
    toast("success", `Retour à la version ${short}`);
    await reloadAll(root);
  } else {
    await reloadAll(root);
  }
}

/** The project is linked to GitHub and we are online: tags are sent there (or removed) at once. */
const tagsOnline = (root: string) => !!getProject(root)?.git?.has_remote && useStore.getState().online;

export async function gitCreateTag(root: string, commit: string, name: string, message: string) {
  if (!(await guard(async () => { await api.gitCreateTag(root, name, commit, message || null); return true; }))) return;
  await refreshGit(root);
  if (!tagsOnline(root)) {
    toast("success", getProject(root)?.git?.has_remote
      ? t("Étiquette « {name} » créée sur l'ordinateur (hors ligne) : elle partira sur GitHub avec votre prochain envoi.", { name })
      : t("Étiquette « {name} » créée", { name }));
    return;
  }
  try {
    await api.gitShareTag(root, name, false);
    toast("success", t("Étiquette « {name} » créée et envoyée sur GitHub : vos collègues la verront à leur prochaine récupération.", { name }));
  } catch (e) {
    toast("error", t("Étiquette « {name} » créée sur l'ordinateur, mais pas envoyée sur GitHub : {err}", { name, err: errMsg(e) }));
  }
}

export async function gitDeleteTag(root: string, name: string) {
  const online = tagsOnline(root);
  const ok = await askConfirm({
    title: "Supprimer l'étiquette",
    message: online
      ? t("Supprimer l'étiquette « {name} », ici et sur GitHub ? (Les versions ne sont pas touchées.)", { name })
      : t("Supprimer l'étiquette « {name} » ? (Les versions ne sont pas touchées.)", { name }),
    confirm: "Supprimer", danger: true,
  });
  if (!ok || !(await guard(async () => { await api.gitDeleteTag(root, name); return true; }))) return;
  await refreshGit(root);
  if (!online) {
    // Offline, GitHub still has it and the next pull brings it back: say so instead of letting it reappear unexplained.
    if (getProject(root)?.git?.has_remote) toast("info", t("Étiquette « {name} » retirée de l'ordinateur seulement. Si elle est aussi sur GitHub, elle reviendra à la prochaine récupération : supprimez-la de nouveau une fois connecté à internet.", { name }));
    return;
  }
  try { await api.gitShareTag(root, name, true); }
  catch (e) { toast("error", t("Étiquette retirée de l'ordinateur, mais pas de GitHub : {err}", { err: errMsg(e) })); }
}

// ───────────────────────── merge conflicts ─────────────────────────

export async function loadConflicts(root: string, files?: string[]) {
  const git = getProject(root)?.git ?? (await api.gitStatus(root));
  const list = files ?? git.files.filter((f) => f.conflicted).map((f) => f.path);
  if (!list.length) {
    updateProject(root, { conflict: { files: [], current: "", segments: [], binary: false, choices: [] } });
    return;
  }
  await selectConflictFile(root, list[0], list);
}

export async function selectConflictFile(root: string, path: string, files?: string[]) {
  const known = files ?? getProject(root)?.conflict?.files ?? [path];
  let segments: Awaited<ReturnType<typeof api.gitConflictSegments>> = [];
  let binary = false;
  try {
    segments = await api.gitConflictSegments(root, path);
  } catch {
    binary = true;
  }
  const n = segments.filter((s) => s.type === "conflict").length;
  updateProject(root, { conflict: { files: known, current: path, segments, binary, choices: binary ? [null] : Array(n).fill(null) } });
  useStore.setState({ panel: "git" });
}

export function setConflictChoice(root: string, index: number, choice: ChoiceDraft | null) {
  updateProject(root, (p) => (p.conflict ? { conflict: { ...p.conflict, choices: p.conflict.choices.map((c, i) => (i === index ? choice : c)) } } : {}));
}

export async function resolveConflictFile(root: string) {
  const c = getProject(root)?.conflict;
  if (!c || !c.current) return;
  const path = c.current;
  if (c.binary) {
    const ch = c.choices[0];
    if (!ch || ch.kind === "custom" || ch.kind === "both") return;
    if (!(await guard(async () => { await api.gitResolveSide(root, path, ch.kind === "ours"); return true; }))) return;
  } else {
    if (c.choices.some((x) => x === null)) return toast("error", "Choisissez une version pour chaque conflit.");
    const choices: Choice[] = c.choices.map((x) => (x!.kind === "custom" ? { choice: "custom", text: x!.text } : { choice: x!.kind }));
    if (!(await guard(async () => { await api.gitResolveConflicts(root, path, choices); return true; }))) return;
  }
  const status = await api.gitStatus(root);
  const left = status.files.filter((f) => f.conflicted).map((f) => f.path);
  updateProject(root, { git: status });
  await reloadAll(root);
  if (left.length) await loadConflicts(root, left);
  else updateProject(root, { conflict: { files: [], current: "", segments: [], binary: false, choices: [] } });
}

export async function finishMerge(root: string) {
  if (await guard(async () => { await api.gitFinishMerge(root, null); return true; })) {
    updateProject(root, { conflict: null });
    toast("success", "Fusion terminée. Vous pouvez maintenant envoyer vos changements.");
    await reloadAll(root);
  }
}

export async function abortMerge(root: string) {
  const ok = await askConfirm({ title: "Annuler la fusion", message: "Vos fichiers reviennent à l'état d'avant le Pull. Les changements distants ne sont pas appliqués.", confirm: "Annuler la fusion", danger: true });
  if (ok && (await guard(async () => { await api.gitAbortMerge(root); return true; }))) {
    updateProject(root, { conflict: null });
    await reloadAll(root);
  }
}
