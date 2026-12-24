// Travailler à plusieurs dans un projet : avancement par chapitre, relecture demandée à un collègue, fichiers communs de l'équipe.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { api, errMsg, type CommonFile, type LinkedCommon, type ProgressState, type ProgressStep } from "../api";
import { t } from "../i18n";
import { open as openDialog } from "../lib/dialog";
import { isReadOnly } from "../lib/readonly";
import { spaceFor, teamProject } from "../lib/team";
import { basename } from "../lib/tree";
import { askConfirm, dirtyPaths, getProject, toast, useStore } from "../store";
import { refuseIfReadOnly } from "./access";
import { syncNow } from "./auto";
import { guard, requireOnline } from "./base";
import { myName } from "./claims";
import { openFile, reloadAll, saveAll } from "./files";
import { gitPull, refreshGit } from "./git";
import { changeReminder, loadTeams, openTeamProject } from "./team";
import { templatesKey } from "./team-templates";

// ───────────── avancement ─────────────

const showProgress = (root: string, steps: ProgressStep[]) => useStore.setState((s) => ({ progress: { ...s.progress, [root]: steps } }));

export async function loadProgress(root: string) {
  const steps = await api.progressList(root).catch(() => null);
  if (Array.isArray(steps) && getProject(root)) showProgress(root, steps);
}

/** Change l'état d'un chapitre (`null` : ne plus le suivre) et son responsable. Part chez les autres avec la prochaine version. */
export async function setProgress(root: string, path: string, state: ProgressState | null, who: string): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  const steps = await guard(() => api.progressSet(root, path, state ?? "", state ? who : "", useStore.getState().user?.login ?? myName()));
  if (!Array.isArray(steps)) return false;
  showProgress(root, steps);
  useStore.setState((s) => ({ coversRev: s.coversRev + 1 }));
  void refreshGit(root);
  return true;
}

/** Suit d'un coup tous ces chapitres, « à écrire » ; ceux déjà suivis ne changent pas. */
export async function followChapters(root: string, paths: string[]) {
  const known = new Set((useStore.getState().progress[root] ?? []).map((s) => s.path));
  for (const p of paths) if (!known.has(p) && !(await setProgress(root, p, "todo", ""))) return;
}

// ───────────── demander une relecture ─────────────

/** Y a-t-il ici quelque chose que les collègues n'ont pas encore (frappe, version pas faite ou pas envoyée) ? */
export function notSentYet(root: string): boolean {
  const p = getProject(root);
  return !!p && (dirtyPaths(p).length > 0 || !!p.git?.files.length || (p.git?.ahead ?? 0) > 0);
}

export interface ReviewRequest { /** `null` : tout le document */ file: string | null; login: string; note: string; due: string | null; /** envoyer d'abord mes modifications */ send: boolean }

/** Demande à un membre de l'équipe de relire. Renvoie `true` si la demande est partie (ou gardée pour le retour d'internet). */
export async function askReview(root: string, q: ReviewRequest): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  const found = teamProject(useStore.getState().teams?.teams, root);
  if (!found) { toast("error", "Ce projet n'est pas dans une équipe : personne ne peut recevoir la demande."); return false; }
  const step = q.file ? useStore.getState().progress[root]?.find((s) => s.path === q.file) : undefined;
  // Seulement si le projet suit son avancement : on n'impose pas ce suivi à ceux qui ne s'en servent pas.
  if (q.file && useStore.getState().progress[root]?.length && step?.state !== "review") await setProgress(root, q.file, "review", step?.who ?? "");
  if (q.send && !(await syncNow(root, { confirmErrors: true }))) return false; // la raison est déjà affichée
  const sub = spaceFor(found, useStore.getState().teamPeople[found.team.login.toLowerCase()], q.login);
  const text = q.note.trim() || (q.file ? t("Relire « {file} »", { file: basename(q.file) }) : t("Relire « {file} »", { file: found.repo.name }));
  const ok = await changeReminder(found.team.login, sub, { kind: "add", text, due: q.due, project: found.repo.name, assignee: q.login, file: q.file, review: true });
  if (ok && useStore.getState().online) toast("success", t("Relecture demandée à {who} : la demande apparaîtra dans sa cloche.", { who: `@${q.login}` }));
  return ok;
}

/** Ouvre le texte à relire, à jour, avec le panneau où l'on propose ses corrections. */
export async function openReview(org: string, project: string, file: string | null) {
  if (!useStore.getState().teams) await loadTeams(false);
  const find = () => useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase())?.repos.find((r) => r.name.toLowerCase() === project.toLowerCase());
  const repo = find();
  if (!repo) return toast("info", t("Le projet « {name} » n'est plus dans l'équipe, ou vous n'y avez pas accès.", { name: project }));
  await openTeamProject(repo);
  const root = repo.local_path ?? find()?.local_path;
  if (!root || !getProject(root)) return; // téléchargement refusé : le message est déjà affiché
  if (repo.local_path && useStore.getState().online) await gitPull(root, true);
  if (file && !getProject(root)?.tree.some((e) => e.path === file)) toast("info", t("« {file} » n'est pas encore arrivé : la dernière version n'a peut-être pas été envoyée.", { file }));
  else if (file) await openFile(root, file);
  if (!isReadOnly(root)) useStore.setState({ panel: "comments", sidebarOpen: true });
}

// ───────────── fichiers communs d'une équipe ─────────────

const keep = (org: string, sub: string | null, list: CommonFile[]) => useStore.setState((s) => ({ teamCommons: { ...s.teamCommons, [templatesKey(org, sub)]: list } }));

/** Montre tout de suite les fichiers connus, puis les relit sur GitHub. Renvoie le message si la relecture échoue. */
export async function loadTeamCommons(org: string, sub: string | null): Promise<string | null> {
  if (!useStore.getState().teamCommons[templatesKey(org, sub)]) keep(org, sub, (await api.teamCommons(org, sub, false).catch(() => null)) ?? []);
  if (!useStore.getState().online) return null;
  try { keep(org, sub, (await api.teamCommons(org, sub, true)) ?? []); return null; } catch (e) { return errMsg(e); }
}

/** Choisit des fichiers de l'ordinateur et les partage avec l'équipe. Même nom : demandé avant de remplacer. */
export async function addTeamCommons(org: string, sub: string | null): Promise<void> {
  if (!requireOnline()) return;
  const sources = await openDialog({ multiple: true, title: t("Fichiers à partager avec l'équipe") });
  if (!sources?.length) return;
  const known = new Set((useStore.getState().teamCommons[templatesKey(org, sub)] ?? []).map((f) => f.name.toLowerCase()));
  const again = sources.map((s) => basename(s.replace(/\\/g, "/"))).filter((n) => known.has(n.toLowerCase()));
  if (again.length && !(await askConfirm({ title: "Remplacer ces fichiers communs ?", message: t("{files} : la nouvelle version sera proposée dans tous les projets qui s'en servent.", { files: again.join(", ") }), confirm: "Remplacer" }))) return;
  const list = await guard(() => api.teamCommonsAdd(org, sub, sources));
  if (!list) return;
  keep(org, sub, list);
  toast("success", again.length ? "Fichiers communs mis à jour" : "Fichiers ajoutés aux fichiers communs de l'équipe");
}

export async function removeTeamCommon(org: string, sub: string | null, name: string): Promise<void> {
  if (!requireOnline()) return;
  if (!(await askConfirm({ title: t("Retirer « {name} » des fichiers communs ?", { name }), message: "Il ne sera plus proposé à l'équipe. Les copies déjà dans les projets y restent.", confirm: "Retirer", danger: true }))) return;
  const list = await guard(() => api.teamCommonsRemove(org, sub, name));
  if (list) keep(org, sub, list);
}

const showLinks = (root: string, links: LinkedCommon[]) => useStore.setState((s) => ({ commons: { ...s.commons, [root]: links } }));
export const needsUpdate = (l: LinkedCommon) => l.state === "outdated" || l.state === "clash";

/** Où en sont les fichiers communs de ce projet. `refresh` : relire d'abord les originaux sur GitHub. */
export async function loadCommons(root: string, refresh: boolean) {
  const links = await api.commonsStatus(root, refresh && useStore.getState().online && !!useStore.getState().user).catch(() => null);
  if (Array.isArray(links) && getProject(root)) showLinks(root, links);
}

/** À l'ouverture d'un projet : dit si l'équipe a changé un fichier commun. Rien n'est remplacé sans accord. */
export async function checkCommons(root: string) {
  await loadCommons(root, false);
  if (!useStore.getState().commons[root]?.length || isReadOnly(root)) return;
  await loadCommons(root, true);
  const old = (useStore.getState().commons[root] ?? []).filter(needsUpdate);
  if (!old.length || !getProject(root) || isReadOnly(root)) return;
  toast("info", t("L'équipe a changé {n} fichier(s) commun(s) de ce projet : {files}", { n: old.length, files: old.map((l) => l.name).join(", ") }),
    { label: "Voir", run: () => useStore.setState({ modal: { type: "commons", root } }) }, { sticky: true });
}

async function changed(root: string) {
  await reloadAll(root);
  void refreshGit(root);
}

/** Copie un fichier commun dans le projet. Renvoie son chemin. */
export async function useCommon(root: string, org: string, sub: string | null, name: string): Promise<string | null> {
  if (refuseIfReadOnly(root)) return null;
  const paths = await guard(() => api.commonsUse(root, org, sub, [name]));
  if (!paths?.length) return null;
  await loadCommons(root, false);
  await changed(root);
  toast("success", t("« {path} » est dans le projet.", { path: paths[0]! }));
  return paths[0]!;
}

export async function updateCommons(root: string, links: LinkedCommon[]): Promise<boolean> {
  if (refuseIfReadOnly(root) || !links.length) return false;
  if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés."); return false; }
  await loadCommons(root, false); // la frappe vient d'être enregistrée : la copie est peut-être maintenant retouchée
  const now = (useStore.getState().commons[root] ?? []).filter((l) => links.some((x) => x.path === l.path));
  const mine = now.filter((l) => l.state === "clash");
  if (mine.length && !(await askConfirm({ title: "Remplacer vos retouches ?", message: t("{files} : vous l'avez aussi changé dans ce projet. Votre version sera gardée à côté, sous le nom « … (ma version) ».", { files: mine.map((l) => l.path).join(", ") }), confirm: "Mettre à jour" }))) return false;
  const after = await guard(() => api.commonsUpdate(root, now.map((l) => l.path)));
  if (!after) return false;
  showLinks(root, after);
  await changed(root);
  toast("success", t("{n} fichier(s) commun(s) mis à jour", { n: now.length }));
  return true;
}

/** La copie devient un fichier ordinaire du projet. */
export async function releaseCommon(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  const after = await guard(() => api.commonsUnlink(root, path));
  if (after) showLinks(root, after);
}
