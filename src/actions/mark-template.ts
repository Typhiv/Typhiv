// "This project is a template": in "My templates", or, for a team's project, in that team's templates.
// (Part of src/actions.ts: components always import from "../actions".)
import { api, type TemplateInfo } from "../api";
import { t } from "../i18n";
import { pathKey } from "../lib/pinned";
import { askConfirm, toast, useStore } from "../store";
import { guard } from "./base";
import { saveAll } from "./files";
import { loadTemplateFlag, saveAsTemplate } from "./projects";
import { loadTeams } from "./team";
import { loadTeamTemplates, saveTeamTemplate, templatesKey } from "./team-templates";

/** Place where a template can be shared: the whole team (`sub` absent) or a sub-team. */
export interface Space { org: string; sub: string | null; label: string }

/**
 * Team of this project (`null`: personal project) and places where the signed-in person may add a template:
 * the team for an administrator, and the project's sub-teams they manage. The engine checks it again when sending.
 */
export async function templateSpaces(root: string): Promise<{ org: string | null; spaces: Space[] }> {
  if (!useStore.getState().teams && useStore.getState().user) await loadTeams(false);
  const key = pathKey(root);
  for (const tm of useStore.getState().teams?.teams ?? []) {
    const repo = tm.repos.find((r) => r.local_path && pathKey(r.local_path) === key)?.full_name.toLowerCase();
    if (!repo) continue;
    const subs = tm.subteams.filter((s) => s.repos.some((r) => r.toLowerCase() === repo));
    const mine = tm.owner ? subs : useStore.getState().online
      ? (await Promise.all(subs.map(async (s) => ((await api.teamTemplatesManager(tm.login, s.slug).catch(() => false)) ? s : null)))).filter((s) => s !== null)
      : [];
    return { org: tm.login, spaces: [...(tm.owner ? [{ org: tm.login, sub: null, label: tm.login }] : []), ...mine.map((s) => ({ org: tm.login, sub: s.slug, label: s.name }))] };
  }
  return { org: null, spaces: [] };
}

/**
 * This team project is marked as a template, but the team has no template of that name (marked with an older Typhiv, deleted
 * or renamed since): to be said clearly. `false` also when we do not know (offline, personal project).
 */
export async function templateNotShared(root: string, name: string): Promise<boolean> {
  if (!useStore.getState().online || !useStore.getState().user) return false;
  const key = pathKey(root);
  const tm = useStore.getState().teams?.teams.find((x) => x.repos.some((r) => r.local_path && pathKey(r.local_path) === key));
  if (!tm) return false;
  try {
    const lists = await Promise.all([null, ...tm.subteams.map((s) => s.slug)].map((s) => api.teamTemplates(tm.login, s, true)));
    return !lists.flat().some((x) => sameName(x.name, name));
  } catch { return false; }
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Template of the same name already shared here, read again on GitHub. `undefined`: reading failed (message already shown). */
async function shared(at: Space, name: string): Promise<TemplateInfo | null | undefined> {
  const error = await loadTeamTemplates(at.org, at.sub);
  if (error) { toast("error", error); return undefined; }
  return useStore.getState().teamTemplates[templatesKey(at.org, at.sub)]?.find((x) => sameName(x.name, name)) ?? null;
}

/** Saves the project as a template in `at` (absent: "My templates"). `mark`: the folder is also marked as a template. */
export async function makeTemplate(root: string, at: Space | null, name: string, description: string, mark: boolean): Promise<boolean> {
  let ok: boolean;
  if (!at) ok = await saveAsTemplate(root, name, description);
  else {
    if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés."); return false; }
    const old = useStore.getState().online ? await shared(at, name) : null; // offline: saveTeamTemplate says so
    if (old === undefined) return false;
    if (old && !(await askConfirm({ title: t("Remplacer le modèle « {name} » ?", { name: old.name }), message: "L'équipe a déjà un modèle de ce nom. Son contenu sera remplacé par celui de ce projet, pour tous les membres.", confirm: "Remplacer" }))) return false;
    ok = await saveTeamTemplate(at.org, at.sub, old?.id ?? null, { name: old?.name ?? name, description: description.trim() || (old?.description ?? ""), source: root });
  }
  if (ok && mark) {
    await guard(() => api.projectTemplateSet(root, name));
    await loadTemplateFlag(root);
  }
  return ok;
}

/** Marks (or unmarks) the project as a template. */
export async function toggleTemplateFlag(root: string) {
  if (!useStore.getState().templateOf[root]) return useStore.setState({ modal: { type: "save-template", root, mark: true } });
  await guard(() => api.projectTemplateSet(root, null));
  await loadTemplateFlag(root);
  toast("success", (await templateSpaces(root)).org
    ? "Ce dossier n'est plus marqué comme modèle. S'il est dans les modèles de l'équipe, il y reste : on le supprime depuis la page « Équipes »."
    : "Ce dossier n'est plus marqué comme modèle");
}

/** Replaces the saved template (the team's, or mine) with the current state of the project. */
export async function updateTemplate(root: string) {
  const name = useStore.getState().templateOf[root];
  if (!name) return;
  const { org, spaces } = await templateSpaces(root);
  if (!org) return void (await saveAsTemplate(root, name, ""));
  for (const at of useStore.getState().online ? spaces : []) {
    const old = await shared(at, name);
    if (old === undefined) return;
    if (!old) continue;
    if (!(await saveAll(root))) return toast("error", "Certains fichiers n'ont pas pu être enregistrés.");
    return void (await saveTeamTemplate(at.org, at.sub, old.id, { name: old.name, description: old.description, source: root }));
  }
  // Not (or no longer) in the team's templates: we ask again where to put it, rather than guess.
  useStore.setState({ modal: { type: "save-template", root, mark: true } });
}
