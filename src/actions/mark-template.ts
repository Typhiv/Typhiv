// « Ce projet est un modèle » : dans « Mes modèles », ou, pour le projet d'une équipe, dans les modèles de cette équipe.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { api, type TemplateInfo } from "../api";
import { t } from "../i18n";
import { pathKey } from "../lib/pinned";
import { askConfirm, toast, useStore } from "../store";
import { guard } from "./base";
import { saveAll } from "./files";
import { loadTemplateFlag, saveAsTemplate } from "./projects";
import { loadTeams } from "./team";
import { loadTeamTemplates, saveTeamTemplate, templatesKey } from "./team-templates";

/** Endroit où un modèle peut être partagé : toute l'équipe (`sub` absent) ou une sous-équipe. */
export interface Space { org: string; sub: string | null; label: string }

/**
 * Équipe de ce projet (`null` : projet personnel) et endroits où la personne connectée a le droit d'ajouter un modèle :
 * l'équipe pour un administrateur, et les sous-équipes du projet qu'elle gère. Le moteur le vérifie de nouveau à l'envoi.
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
 * Ce projet d'équipe est marqué comme modèle, mais l'équipe n'a pas de modèle de ce nom (marqué avec un ancien Typhiv, supprimé
 * ou renommé depuis) : à dire clairement. `false` aussi quand on ne sait pas (hors ligne, projet personnel).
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

/** Modèle de même nom déjà partagé ici, relu sur GitHub. `undefined` : la relecture a échoué (message déjà montré). */
async function shared(at: Space, name: string): Promise<TemplateInfo | null | undefined> {
  const error = await loadTeamTemplates(at.org, at.sub);
  if (error) { toast("error", error); return undefined; }
  return useStore.getState().teamTemplates[templatesKey(at.org, at.sub)]?.find((x) => sameName(x.name, name)) ?? null;
}

/** Enregistre le projet comme modèle dans `at` (absent : « Mes modèles »). `mark` : le dossier est aussi marqué comme modèle. */
export async function makeTemplate(root: string, at: Space | null, name: string, description: string, mark: boolean): Promise<boolean> {
  let ok: boolean;
  if (!at) ok = await saveAsTemplate(root, name, description);
  else {
    if (!(await saveAll(root))) { toast("error", "Certains fichiers n'ont pas pu être enregistrés."); return false; }
    const old = useStore.getState().online ? await shared(at, name) : null; // hors ligne : saveTeamTemplate le dit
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

/** Marque (ou démarque) le projet comme modèle. */
export async function toggleTemplateFlag(root: string) {
  if (!useStore.getState().templateOf[root]) return useStore.setState({ modal: { type: "save-template", root, mark: true } });
  await guard(() => api.projectTemplateSet(root, null));
  await loadTemplateFlag(root);
  toast("success", (await templateSpaces(root)).org
    ? "Ce dossier n'est plus marqué comme modèle. S'il est dans les modèles de l'équipe, il y reste : on le supprime depuis la page « Équipes »."
    : "Ce dossier n'est plus marqué comme modèle");
}

/** Remplace le modèle enregistré (celui de l'équipe, ou le mien) par l'état actuel du projet. */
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
  // Pas (ou plus) dans les modèles de l'équipe : on redemande où le mettre, plutôt que de deviner.
  useStore.setState({ modal: { type: "save-template", root, mark: true } });
}
