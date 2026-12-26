// "Read-only" projects: know whether a project can be modified, lock it, and make one's own copy of it.
// (Part of src/actions.ts: components always import from "../actions".) Rules: src/lib/readonly.ts.
import { api } from "../api";
import { isReadOnly, mustLock, READ_ONLY, rootKey, sameRoot, setLocked } from "../lib/readonly";
import { t } from "../i18n";
import { askText, dirtyPaths, getProject, toast, useStore } from "../store";
import { guard } from "./base";
import { saveAll } from "./files";
import { openProjectAt } from "./projects";

// ───────────── memory: a locked project stays so offline and at the next launch ─────────────

const STORAGE = "typhive-readonly";
const readMemory = (): Record<string, string> => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch { return {}; }
};
function remember(root: string, repo: string | null) {
  const all = readMemory();
  if (repo) all[rootKey(root)] = repo;
  else delete all[rootKey(root)];
  try { localStorage.setItem(STORAGE, JSON.stringify(all)); } catch { /* storage unavailable: checked again at the next opening */ }
}

/** Locks (`repo` = its name on GitHub) or unlocks (`null`) a project. */
export function setReadOnly(root: string, repo: string | null) {
  setLocked(root, !!repo);
  remember(root, repo);
  if ((useStore.getState().readOnly[root] ?? null) === repo) return;
  useStore.setState((s) => {
    const readOnly = { ...s.readOnly };
    if (repo) readOnly[root] = repo;
    else delete readOnly[root];
    return { readOnly };
  });
}

/** The project, if it belongs to a team of the signed-in account. */
const teamRepoAt = (root: string) => useStore.getState().teams?.teams.flatMap((x) => x.repos).find((r) => r.local_path && sameRoot(r.local_path, root));
/** Do we already know that this project is not ours to rename? (The button is then removed; otherwise GitHub is asked on click.) */
export const renameBlocked = (s: Pick<ReturnType<typeof useStore.getState>, "teams" | "readOnly">, root: string): boolean =>
  !!s.readOnly[root] || !!s.teams?.teams.some((x) => x.repos.some((r) => !r.can_admin && !!r.local_path && sameRoot(r.local_path, root)));
const inTeams = (fullName: string) => !!useStore.getState().teams?.teams.some((x) => x.repos.some((r) => r.full_name.toLowerCase() === fullName.toLowerCase()));

/** On opening, without waiting for GitHub: what we already know (last check, or list of teams). */
export function restoreAccess(root: string) {
  const known = teamRepoAt(root);
  setReadOnly(root, known ? (known.can_write ? null : known.full_name) : readMemory()[rootKey(root)] ?? null);
}

/** Locks an open project: what was just typed is saved first. */
async function lock(root: string, repo: string) {
  if (!isReadOnly(root)) {
    await saveAll(root);
    const p = getProject(root);
    if (p && dirtyPaths(p).length) return; // the disk refused: we do not lock a text that is saved nowhere
  }
  setReadOnly(root, repo);
}

/** Asks GitHub whether the signed-in account can modify this project. Without an answer (offline…), nothing changes. */
export async function checkAccess(root: string) {
  const login = useStore.getState().user?.login;
  if (!login || !useStore.getState().online) return;
  const info = await api.githubRepoInfo(root).catch(() => undefined);
  if (info === undefined || useStore.getState().user?.login !== login) return;
  const name = info ? `${info.owner}/${info.name}` : "";
  if (info && mustLock(info, inTeams(name))) await lock(root, name);
  else setReadOnly(root, null);
}

/** The list of teams was just read again: the permissions of open projects may have changed. */
function applyTeamRights() {
  for (const root of new Set(useStore.getState().panes)) {
    const r = teamRepoAt(root);
    if (!r) continue;
    if (!r.can_write) void lock(root, r.full_name);
    else if (isReadOnly(root)) setReadOnly(root, null);
  }
}

/** Checks open projects again when the account changes or the internet comes back. */
export function watchAccess() {
  return useStore.subscribe((s, before) => {
    if (s.teams !== before.teams) applyTeamRights();
    if (s.user?.login !== before.user?.login || (s.online && !before.online)) for (const root of new Set(s.panes)) void checkAccess(root);
  });
}

let saidAt = 0;
/** Says (at most every 4 seconds) why nothing happens. Returns `true` if the project is read-only. */
export function refuseIfReadOnly(root: string | null | undefined): boolean {
  if (!root || !isReadOnly(root)) return false;
  if (Date.now() - saidAt > 4000) {
    saidAt = Date.now();
    toast("info", READ_ONLY, { label: "Faire ma copie modifiable", run: () => void copyToEdit(root) });
  }
  return true;
}

/** Independent copy of the project (without a link to GitHub), which can be modified, stored with the other projects. */
export async function copyToEdit(root: string) {
  const name = await askText({ title: "Faire ma copie modifiable", label: "Nom de la copie (elle est à vous : rien ne change dans le projet d'origine)", initial: t("{name} (ma copie)", { name: getProject(root)?.name ?? "" }), confirm: "Créer la copie" });
  if (!name?.trim()) return;
  const dest = await guard(async () => api.projectDuplicate(root, await api.defaultProjectsDir(), name.trim(), false));
  if (!dest) return;
  toast("success", "Copie créée : vous pouvez la modifier librement.");
  await openProjectAt(dest);
}

/** "Pull" could not complete in a read-only project: changes made here are in the way. */
export const explainPullConflict = (root: string) =>
  toast("error", "D'anciennes modifications faites sur cet ordinateur empêchent de récupérer la dernière version. Faites votre copie modifiable pour les garder, puis téléchargez à nouveau le projet depuis la page « Équipes ».",
    { label: "Faire ma copie modifiable", run: () => void copyToEdit(root) }, { sticky: true });

