// Several people in a project: project label, review requested from a colleague, shared files of the team.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, errMsg, type CommonFile, type LinkedCommon, type ProjectState, type ProjectStatus } from "../api";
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

// ───────────── project label ─────────────

const showStatus = (root: string, status: ProjectStatus | null) => useStore.setState((s) => ({ status: { ...s.status, [root]: status } }));

export async function loadStatus(root: string) {
  const s = await api.statusGet(root).catch(() => undefined);
  if (s !== undefined && getProject(root)) showStatus(root, s);
}

/** Changes the label of a project, open or not (`null`: remove it). Reaches the others with the next version. */
export async function setStatus(root: string, state: ProjectState | null): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  const got = await guard(async () => ({ status: await api.statusSet(root, state ?? "", useStore.getState().user?.login ?? myName()) }));
  if (!got) return false;
  useStore.setState((s) => ({ coversRev: s.coversRev + 1 }));
  if (getProject(root)) { showStatus(root, got.status); void refreshGit(root); }
  return true;
}

// ───────────── requesting a review ─────────────

/** Is there something here colleagues do not have yet (typing, version not made or not sent)? */
export function notSentYet(root: string): boolean {
  const p = getProject(root);
  return !!p && (dirtyPaths(p).length > 0 || !!p.git?.files.length || (p.git?.ahead ?? 0) > 0);
}

export interface ReviewRequest { /** `null`: the whole document */ file: string | null; login: string; note: string; due: string | null; /** send my changes first */ send: boolean }

/** Asks a team member to review. Returns `true` if the request was sent (or kept until the internet is back). */
export async function askReview(root: string, q: ReviewRequest): Promise<boolean> {
  if (refuseIfReadOnly(root)) return false;
  const found = teamProject(useStore.getState().teams?.teams, root);
  if (!found) { toast("error", "Ce projet n'est pas dans une équipe : personne ne peut recevoir la demande."); return false; }
  if (q.send && !(await syncNow(root, { confirmErrors: true }))) return false; // the reason is already displayed
  const sub = spaceFor(found, useStore.getState().teamPeople[found.team.login.toLowerCase()], q.login);
  const text = q.note.trim() || (q.file ? t("Relire « {file} »", { file: basename(q.file) }) : t("Relire « {file} »", { file: found.repo.name }));
  const ok = await changeReminder(found.team.login, sub, { kind: "add", text, due: q.due, project: found.repo.name, assignee: q.login, file: q.file, review: true });
  if (ok && useStore.getState().online) toast("success", t("Relecture demandée à {who} : la demande apparaîtra dans sa cloche.", { who: `@${q.login}` }));
  return ok;
}

/** Opens the text to review, up to date, with the panel where corrections are suggested. */
export async function openReview(org: string, project: string, file: string | null) {
  if (!useStore.getState().teams) await loadTeams(false);
  const find = () => useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase())?.repos.find((r) => r.name.toLowerCase() === project.toLowerCase());
  const repo = find();
  if (!repo) return toast("info", t("Le projet « {name} » n'est plus dans l'équipe, ou vous n'y avez pas accès.", { name: project }));
  await openTeamProject(repo);
  const root = repo.local_path ?? find()?.local_path;
  if (!root || !getProject(root)) return; // download refused: the message is already displayed
  if (repo.local_path && useStore.getState().online) await gitPull(root, true);
  if (file && !getProject(root)?.tree.some((e) => e.path === file)) toast("info", t("« {file} » n'est pas encore arrivé : la dernière version n'a peut-être pas été envoyée.", { file }));
  else if (file) await openFile(root, file);
  if (!isReadOnly(root)) useStore.setState({ panel: "comments", sidebarOpen: true });
}

// ───────────── shared files of a team ─────────────

const keep = (org: string, sub: string | null, list: CommonFile[]) => useStore.setState((s) => ({ teamCommons: { ...s.teamCommons, [templatesKey(org, sub)]: list } }));

/** Shows the known files at once, then reads them again on GitHub. Returns the message if reading fails. */
export async function loadTeamCommons(org: string, sub: string | null): Promise<string | null> {
  if (!useStore.getState().teamCommons[templatesKey(org, sub)]) keep(org, sub, (await api.teamCommons(org, sub, false).catch(() => null)) ?? []);
  if (!useStore.getState().online) return null;
  try { keep(org, sub, (await api.teamCommons(org, sub, true)) ?? []); return null; } catch (e) { return errMsg(e); }
}

/** Chooses files from the computer and shares them with the team. Same name: asked before replacing. */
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

/** Where this project's shared files stand. `refresh`: first read the originals again on GitHub. */
export async function loadCommons(root: string, refresh: boolean) {
  const links = await api.commonsStatus(root, refresh && useStore.getState().online && !!useStore.getState().user).catch(() => null);
  if (Array.isArray(links) && getProject(root)) showLinks(root, links);
}

/** When opening a project: says whether the team changed a shared file. Nothing is replaced without agreement. */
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

/** Copies a shared file into the project. Returns its path. */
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
  await loadCommons(root, false); // typing was just saved: the copy may now be edited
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

/** The copy becomes an ordinary project file. */
export async function releaseCommon(root: string, path: string) {
  if (refuseIfReadOnly(root)) return;
  const after = await guard(() => api.commonsUnlink(root, path));
  if (after) showLinks(root, after);
}
