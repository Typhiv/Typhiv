// What Typhiv does on its own: Git's simple mode, automatic versions, periodic synchronisation and backups.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, errMsg } from "../api";
import { makeSchedule } from "../lib/schedule";
import { t } from "../i18n";
import { withoutTeamNotices } from "../lib/notices";
import { isReadOnly } from "../lib/readonly";
import { getProject, toast, useStore } from "../store";
import { guard, isLocalMode, setPref, autoBackupOn, requireOnline } from "./base";
import { saveAll } from "./files";
import { okDespiteErrors, loadConflicts, pushAfterOthers, refreshGit, gitPull, gitSync, receive, stageAll, toastGitError } from "./git";

// ───────────────────────── Git in simple mode ─────────────────────────

/** Simple mode: Typhiv saves the versions and sends them on its own, every N minutes. */
export const simpleMode = () => useStore.getState().settings.prefs["gitSimple"] === true;
export const simpleMinutes = () => { const n = Number(useStore.getState().settings.prefs["gitSimpleMin"] ?? 10); return n > 0 ? n : 10; };
export const SIMPLE_SUBJECT = "Version automatique";

/** Projects for which "enter your name" was already said during this session (automatic synchronisation). */
const warnedIdentity = new Set<string>();

/**
 * Missing Git identity: taken from the signed-in GitHub account ("noreply" address, the real e-mail is never
 * published). Without an account: the name is asked for. `silent` (automatic call): never a window popping up while
 * typing, but a single message, with a button to enter it.
 */
async function ensureIdentity(root: string, silent = false): Promise<boolean> {
  const u = useStore.getState().user;
  if (!u) {
    const ask = () => useStore.setState({ modal: { type: "identity", then: () => void syncNow(root) } });
    if (!silent) ask();
    else if (!warnedIdentity.has(root)) {
      warnedIdentity.add(root);
      toast("info", "Pour créer des versions automatiquement, Typhiv a besoin de votre nom (il apparaît dans l'historique). Rien n'est perdu : vos fichiers restent enregistrés sur l'ordinateur.", { label: "Indiquer mon nom", run: ask });
    }
    return false;
  }
  const email = u.noreply_email || `${u.id}+${u.login}@users.noreply.github.com`;
  return !!(await guard(async () => { await api.gitSetIdentity(root, u.name?.trim() || u.login, email); return true; }));
}

const syncing = new Set<string>();
const lastSimple = new Map<string, number>();
/** Projects for which "not signed in to GitHub" was already said during this session (automatic synchronisation). */
const warnedSignedOut = new Set<string>();
/** Same sentence as the Rust core (git.rs, NOT_SIGNED_IN): a single translation for both. */
export const NOT_SIGNED_IN = "Vous n'êtes pas connecté à GitHub dans Typhiv : connectez-vous pour envoyer et récupérer votre travail. Rien n'est perdu, votre travail reste enregistré sur l'ordinateur.";

/**
 * One-click synchronisation: saves the files, creates a version if there are changes, pulls those of
 * others then pushes. Offline, the version stays on the computer and will leave at the next synchronisation.
 * `silent`: automatic call (no message when all goes well). Returns `true` if everything possible succeeded.
 */
export async function syncNow(root: string, opts: { silent?: boolean; push?: boolean; subject?: string; confirmErrors?: boolean } = {}): Promise<boolean> {
  if (syncing.has(root)) return true;
  if (isReadOnly(root)) {
    lastSimple.set(root, Date.now());
    if (opts.silent && !useStore.getState().online) return true;
    return gitPull(root, opts.silent); // nothing to push: we only pull the latest version
  }
  if (opts.confirmErrors && !(await okDespiteErrors(root, "send"))) return false;
  syncing.add(root);
  lastSimple.set(root, Date.now());
  const say = (kind: "info" | "success" | "error", text: string) => { if (!opts.silent || kind === "error") toast(kind, text); };
  try {
    if (!(await saveAll(root))) return false;
    let kept = getProject(root)?.saved;
    let g = await api.gitStatus(root);
    if (!g.is_repo) {
      await api.gitInit(root);
      g = await api.gitStatus(root);
    }
    if (g.in_merge || g.files.some((f) => f.conflicted)) {
      await loadConflicts(root);
      say("error", "Un conflit attend votre choix dans le panneau Git avant de pouvoir synchroniser.");
      return false;
    }
    if (g.identity_missing && !(await ensureIdentity(root, opts.silent))) return false;
    let made = false;
    if (g.files.length) {
      made = await stageAll(root, !opts.silent, g.files.map((f) => f.path));
      if (made) await api.gitCommit(root, opts.subject ?? SIMPLE_SUBJECT, "Version enregistrée automatiquement par Typhiv.");
    }
    const online = useStore.getState().online;
    // Nobody is signed in to GitHub: Git could not push. The version is kept on the computer and we simply say so.
    if (g.has_remote && opts.push !== false && online && !useStore.getState().user) {
      if (!opts.silent || !warnedSignedOut.has(root)) {
        warnedSignedOut.add(root);
        toast("info", NOT_SIGNED_IN, { label: "Se connecter à GitHub", run: () => useStore.setState({ modal: { type: "login" } }) });
      }
      return true;
    }
    if (g.has_remote && opts.push !== false && online) {
      // Saved since (typing went on): put into a version, otherwise Git would refuse to merge the two texts.
      const keep = async () => {
        if (getProject(root)?.saved === kept) return;
        kept = getProject(root)?.saved;
        const files = (await api.gitStatus(root)).files.map((f) => f.path);
        if (files.length && await stageAll(root, false, files)) await api.gitCommit(root, opts.subject ?? SIMPLE_SUBJECT, "Version enregistrée automatiquement par Typhiv.");
      };
      const pulled = await receive(root, keep);
      if (pulled.conflicts.length) {
        toast("error", pulled.message);
        await loadConflicts(root, pulled.conflicts);
        return false;
      }
      const after = await api.gitStatus(root);
      if (after.ahead > 0 || !after.upstream) {
        // A colleague may have pushed just now: we pull and start again, instead of displaying an error.
        const conflicts = await pushAfterOthers(root, keep);
        if (conflicts.length) {
          toast("error", t("{n} fichier(s) en conflit à résoudre", { n: conflicts.length }));
          await loadConflicts(root, conflicts);
          return false;
        }
      }
      say("success", pulled.up_to_date ? "Synchronisé avec GitHub" : "Synchronisé : les changements des autres ont été récupérés");
      useStore.setState((st) => ({ notices: withoutTeamNotices(st.notices, root) })); // synchronised: announcements read
    } else if (g.has_remote && !online) {
      if (made) say("info", "Hors ligne : version enregistrée sur l'ordinateur. Elle sera envoyée sur GitHub au retour d'internet.");
    } else if (made) {
      say("success", "Version enregistrée");
    }
    return true;
  } catch (e) {
    // In automatic mode, a network cut is not an error to display: we will try again.
    if (!opts.silent || !/connexion|internet|réseau|temporaire/i.test(errMsg(e))) toastGitError(root, e);
    else void api.logEvent("INFO", `Synchronisation automatique reportée : ${errMsg(e)}`);
    return false;
  } finally {
    syncing.delete(root);
    await refreshGit(root);
  }
}

/** Every minute: in simple mode, synchronises the open projects whose delay has elapsed. */
export async function simpleTick() {
  if (!simpleMode() || isLocalMode()) return;
  const every = simpleMinutes() * 60_000;
  for (const root of useStore.getState().panes) {
    if (Date.now() - (lastSimple.get(root) ?? 0) < every) continue;
    const g = getProject(root)?.git;
    if (!g?.is_repo) continue;
    await syncNow(root, { silent: true });
  }
}

export async function setSimpleMode(on: boolean) {
  await setPref("gitSimple", on);
  if (on) {
    // We start from the present moment: the first automatic synchronisation happens after the chosen delay.
    for (const root of useStore.getState().panes) lastSimple.set(root, Date.now());
    toast("success", t("Mode simple activé : Typhiv enregistre et envoie votre travail toutes les {n} minutes.", { n: simpleMinutes() }));
  }
}

/** Last runs of the automatic tasks (backups, synchronisation), by project. See lib/schedule.ts. */
const backupSchedule = makeSchedule(Date.now());
const syncSchedule = makeSchedule(Date.now());

/** Automatic local backup: every 10 minutes, only if something has changed. */
export async function backupTick() {
  if (!autoBackupOn()) return;
  const now = Date.now();
  for (const root of useStore.getState().panes) {
    if (isReadOnly(root)) continue; // nothing can change there, and the team's version is on GitHub
    if (!backupSchedule.due(root, now, 10 * 60_000)) continue;
    try {
      await api.backupNow(root);
      backupSchedule.done(root, now);
    } catch { /* disk full or folder missing: we will try again next minute */ }
  }
}

export async function autoSyncTick() {
  const { settings, panes } = useStore.getState();
  const minutes = settings.auto_sync_minutes;
  if (!minutes || simpleMode()) return; // simple mode has its own synchronisation
  const now = Date.now();
  for (const root of panes) {
    if (!syncSchedule.due(root, now, minutes * 60_000)) continue;
    const g = getProject(root)?.git;
    if (g?.is_repo && g.has_remote && !g.in_merge && requireOnline(true)) {
      syncSchedule.done(root, now);
      await gitSync(root, { auto: true }); // automatic: never a question popping up
    }
  }
}

// ───────────────────────── automatic versions ─────────────────────────

export const AUTO_VERSION_SUBJECT = "Version automatique";
const lastAuto = new Map<string, number>();
export async function autoVersionTick() {
  const min = Number(useStore.getState().settings.prefs["autoVersionMin"] ?? 0);
  if (!min || simpleMode()) return;
  for (const root of useStore.getState().panes) {
    if (isReadOnly(root) || Date.now() - (lastAuto.get(root) ?? 0) < min * 60_000) continue;
    try {
      const g = await api.gitStatus(root);
      if (!g.is_repo || g.in_merge || g.identity_missing || g.files.length === 0) continue;
      if (!(await saveAll(root))) continue;
      if (!(await stageAll(root, false, g.files.map((f) => f.path)))) { lastAuto.set(root, Date.now()); continue; }
      await api.gitCommit(root, AUTO_VERSION_SUBJECT, "Version enregistrée automatiquement par Typhiv.");
      lastAuto.set(root, Date.now());
      await refreshGit(root);
    } catch { /* conflict, locked repository: we will try again */ }
  }
}
