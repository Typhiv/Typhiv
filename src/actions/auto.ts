// Ce que Typhiv fait tout seul : mode simple de Git, versions automatiques, synchronisation et sauvegardes périodiques.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { api, errMsg } from "../api";
import { makeSchedule } from "../lib/schedule";
import { t } from "../i18n";
import { withoutTeamNotices } from "../lib/notices";
import { isReadOnly } from "../lib/readonly";
import { getProject, toast, useStore } from "../store";
import { guard, isLocalMode, setPref, autoBackupOn, requireOnline } from "./base";
import { saveAll } from "./files";
import { okDespiteErrors, loadConflicts, pushAfterOthers, refreshGit, gitPull, gitSync, receive, stageAll, toastGitError } from "./git";

// ───────────────────────── Git en mode simple ─────────────────────────

/** Mode simple : Typhiv enregistre les versions et les envoie tout seul, toutes les N minutes. */
export const simpleMode = () => useStore.getState().settings.prefs["gitSimple"] === true;
export const simpleMinutes = () => { const n = Number(useStore.getState().settings.prefs["gitSimpleMin"] ?? 10); return n > 0 ? n : 10; };
export const SIMPLE_SUBJECT = "Version automatique";

/** Projets pour lesquels « indiquez votre nom » a déjà été dit pendant cette session (synchronisation automatique). */
const warnedIdentity = new Set<string>();

/**
 * Identité Git manquante : prise du compte GitHub connecté (adresse « noreply », l'e-mail réel n'est jamais publié).
 * Sans compte : on demande le nom. `silent` (appel automatique) : jamais de fenêtre qui surgit pendant la frappe, mais
 * un seul message, avec un bouton pour l'indiquer.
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
/** Projets pour lesquels « pas connecté à GitHub » a déjà été dit pendant cette session (synchronisation automatique). */
const warnedSignedOut = new Set<string>();
/** Même phrase que le cœur Rust (git.rs, NOT_SIGNED_IN) : une seule traduction pour les deux. */
export const NOT_SIGNED_IN = "Vous n'êtes pas connecté à GitHub dans Typhiv : connectez-vous pour envoyer et récupérer votre travail. Rien n'est perdu, votre travail reste enregistré sur l'ordinateur.";

/**
 * Synchronisation en un clic : enregistre les fichiers, crée une version s'il y a des modifications, récupère celles des
 * autres puis envoie. Hors ligne, la version reste sur l'ordinateur et partira à la prochaine synchronisation.
 * `silent` : appel automatique (pas de message quand tout va bien). Renvoie `true` si tout ce qui était possible a réussi.
 */
export async function syncNow(root: string, opts: { silent?: boolean; push?: boolean; subject?: string; confirmErrors?: boolean } = {}): Promise<boolean> {
  if (syncing.has(root)) return true;
  if (isReadOnly(root)) {
    lastSimple.set(root, Date.now());
    if (opts.silent && !useStore.getState().online) return true;
    return gitPull(root, opts.silent); // rien à envoyer : on récupère seulement la dernière version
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
    // Personne n'est connecté à GitHub : Git ne pourrait pas envoyer. On garde la version sur l'ordinateur et on le dit simplement.
    if (g.has_remote && opts.push !== false && online && !useStore.getState().user) {
      if (!opts.silent || !warnedSignedOut.has(root)) {
        warnedSignedOut.add(root);
        toast("info", NOT_SIGNED_IN, { label: "Se connecter à GitHub", run: () => useStore.setState({ modal: { type: "login" } }) });
      }
      return true;
    }
    if (g.has_remote && opts.push !== false && online) {
      // Enregistré depuis (on continue de taper) : rangé dans une version, sinon Git refuserait de réunir les deux textes.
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
        // Un collègue a pu envoyer à l'instant : on récupère et on recommence, au lieu d'afficher une erreur.
        const conflicts = await pushAfterOthers(root, keep);
        if (conflicts.length) {
          toast("error", t("{n} fichier(s) en conflit à résoudre", { n: conflicts.length }));
          await loadConflicts(root, conflicts);
          return false;
        }
      }
      say("success", pulled.up_to_date ? "Synchronisé avec GitHub" : "Synchronisé : les changements des autres ont été récupérés");
      useStore.setState((st) => ({ notices: withoutTeamNotices(st.notices, root) })); // synchronisé : annonces lues
    } else if (g.has_remote && !online) {
      if (made) say("info", "Hors ligne : version enregistrée sur l'ordinateur. Elle sera envoyée sur GitHub au retour d'internet.");
    } else if (made) {
      say("success", "Version enregistrée");
    }
    return true;
  } catch (e) {
    // En automatique, une coupure de réseau n'est pas une erreur à afficher : on réessaiera.
    if (!opts.silent || !/connexion|internet|réseau|temporaire/i.test(errMsg(e))) toastGitError(root, e);
    else void api.logEvent("INFO", `Synchronisation automatique reportée : ${errMsg(e)}`);
    return false;
  } finally {
    syncing.delete(root);
    await refreshGit(root);
  }
}

/** Chaque minute : en mode simple, synchronise les projets ouverts dont le délai est écoulé. */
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
    // On repart du moment présent : la première synchronisation automatique a lieu après le délai choisi.
    for (const root of useStore.getState().panes) lastSimple.set(root, Date.now());
    toast("success", t("Mode simple activé : Typhiv enregistre et envoie votre travail toutes les {n} minutes.", { n: simpleMinutes() }));
  }
}

/** Derniers passages des tâches automatiques (sauvegardes, synchronisation), par projet. Voir lib/schedule.ts. */
const backupSchedule = makeSchedule(Date.now());
const syncSchedule = makeSchedule(Date.now());

/** Sauvegarde locale automatique : toutes les 10 minutes, seulement si quelque chose a changé. */
export async function backupTick() {
  if (!autoBackupOn()) return;
  const now = Date.now();
  for (const root of useStore.getState().panes) {
    if (isReadOnly(root)) continue; // rien ne peut y changer, et la version de l'équipe est sur GitHub
    if (!backupSchedule.due(root, now, 10 * 60_000)) continue;
    try {
      await api.backupNow(root);
      backupSchedule.done(root, now);
    } catch { /* disque plein ou dossier absent : on réessaiera à la prochaine minute */ }
  }
}

export async function autoSyncTick() {
  const { settings, panes } = useStore.getState();
  const minutes = settings.auto_sync_minutes;
  if (!minutes || simpleMode()) return; // le mode simple a sa propre synchronisation
  const now = Date.now();
  for (const root of panes) {
    if (!syncSchedule.due(root, now, minutes * 60_000)) continue;
    const g = getProject(root)?.git;
    if (g?.is_repo && g.has_remote && !g.in_merge && requireOnline(true)) {
      syncSchedule.done(root, now);
      await gitSync(root, { auto: true }); // automatique : jamais de question qui surgit
    }
  }
}

// ───────────────────────── versions automatiques ─────────────────────────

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
    } catch { /* conflit, dépôt verrouillé : on réessaiera */ }
  }
}
