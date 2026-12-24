// Modèles partagés par une équipe ou une sous-équipe : les lire, en ajouter, les changer, les retirer, en faire une copie.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».) Rangés par le moteur dans le dépôt
// privé de l'équipe (team_templates.rs) ; une copie reste sur l'ordinateur, utilisable hors ligne.
import { api, errMsg, type TemplateInfo } from "../api";
import { t } from "../i18n";
import { askChoice, askConfirm, toast, useStore } from "../store";
import { guard, requireOnline } from "./base";
import { saveAll } from "./files";
import { closePane, openProjectAt } from "./projects";

export const templatesKey = (org: string, sub: string | null) => `${org.toLowerCase()}/${sub ?? ""}`;

const keep = (org: string, sub: string | null, list: TemplateInfo[]) =>
  useStore.setState((s) => ({ teamTemplates: { ...s.teamTemplates, [templatesKey(org, sub)]: list } }));

/** Montre tout de suite les modèles déjà connus, puis les relit sur GitHub. Renvoie le message si la relecture échoue. */
export async function loadTeamTemplates(org: string, sub: string | null): Promise<string | null> {
  if (!useStore.getState().teamTemplates[templatesKey(org, sub)]) {
    const known = await api.teamTemplates(org, sub, false).catch(() => []);
    keep(org, sub, known);
  }
  if (!useStore.getState().online) return null;
  try { keep(org, sub, await api.teamTemplates(org, sub, true)); return null; } catch (e) { return errMsg(e); }
}

export interface TemplateForm { name: string; description: string; /** « mine:x », dossier d'un projet, ou `null` : garder les fichiers */ source: string | null }

/** Un seul envoi à la fois par espace : deux modèles ajoutés coup sur coup ne se gênent pas. */
const queue = new Map<string, Promise<unknown>>();

/** Ajoute un modèle (`id` absent) ou change celui qui existe. Renvoie `true` si c'est fait. L'envoi continue pendant qu'on travaille. */
export async function saveTeamTemplate(org: string, sub: string | null, id: string | null, f: TemplateForm): Promise<boolean> {
  if (!requireOnline()) return false;
  const key = templatesKey(org, sub), name = f.name.trim();
  const sending = (change: (l: string[]) => string[]) => useStore.setState((s) => ({ templatesSending: { ...s.templatesSending, [key]: change(s.templatesSending[key] ?? []) } }));
  sending((l) => [...l, name]);
  const run = (queue.get(key) ?? Promise.resolve()).then(() => send(org, sub, id, f));
  queue.set(key, run.catch(() => {}));
  try { return await run; } finally { sending((l) => { const k = l.indexOf(name); return l.filter((_, i) => i !== k); }); }
}

async function send(org: string, sub: string | null, id: string | null, f: TemplateForm): Promise<boolean> {
  const before = id ? useStore.getState().teamTemplates[templatesKey(org, sub)]?.find((x) => x.id === id)?.name : undefined;
  const list = await api.teamTemplateSave(org, sub, id, f.name.trim(), f.description.trim(), f.source).catch((e) => { toast("error", errMsg(e)); return null; });
  if (!list) return false;
  keep(org, sub, list);
  if (before && before !== f.name.trim()) await renameMarks(org, before, f.name.trim());
  toast("success", id ? "Modèle de l'équipe mis à jour" : t("« {name} » est maintenant dans les modèles de l'équipe.", { name: f.name.trim() }));
  return true;
}

/** Modèle renommé : les projets de l'équipe marqués avec l'ancien nom (sur cet ordinateur) suivent, sinon ils ne le retrouveraient plus. */
async function renameMarks(org: string, from: string, to: string) {
  const team = useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase());
  for (const r of team?.repos ?? []) {
    if (!r.local_path || (await api.projectTemplateGet(r.local_path).catch(() => null)) !== from) continue;
    await api.projectTemplateSet(r.local_path, to).catch(() => {});
    useStore.setState((s) => ({ templateOf: Object.fromEntries(Object.entries(s.templateOf).map(([k, v]) => [k, v === from && k.replace(/\\/g, "/").toLowerCase() === r.local_path!.replace(/\\/g, "/").toLowerCase() ? to : v])) }));
  }
}

/** « Modifier » : ouvre les fichiers du modèle dans l'éditeur. L'équipe garde l'ancien jusqu'à « Enregistrer pour l'équipe ». */
export async function editTeamTemplate(org: string, sub: string | null, tpl: TemplateInfo) {
  let resume = false;
  if (await api.teamTemplateStarted(tpl.id).catch(() => false)) {
    const r = await askChoice({
      title: t("Reprendre vos modifications de « {name} » ?", { name: tpl.name }),
      message: "Vous aviez commencé à modifier ce modèle sans l'enregistrer pour l'équipe.",
      options: [{ id: "new", label: "Repartir du modèle de l'équipe", kind: "ghost" }, { id: "resume", label: "Reprendre", kind: "primary" }],
    });
    if (r === null) return;
    resume = r === "resume";
  }
  const path = await guard(() => api.teamTemplateOpen(tpl.id, resume));
  if (!path) return;
  useStore.setState((s) => ({ templateEdit: { ...s.templateEdit, [path]: { id: tpl.id, name: tpl.name, team: { org, sub, description: tpl.description } } }, modal: null }));
  await openProjectAt(path, undefined, { remember: false });
}

const closeEdit = async (root: string, id: string) => {
  const i = useStore.getState().panes.indexOf(root);
  if (i >= 0) closePane(i);
  await api.teamTemplateForget(id).catch(() => {}); // dossier encore occupé : « Modifier » proposera de reprendre, rien de grave
};

/** « Enregistrer pour l'équipe » : envoie les fichiers modifiés, puis referme le modèle. En cas d'échec, il reste ouvert. */
export async function shareTemplateEdit(root: string): Promise<boolean> {
  const e = useStore.getState().templateEdit[root];
  if (!e?.team) return false;
  if (!(await saveAll(root))) { toast("error", "Certaines modifications n'ont pas pu être enregistrées : le modèle reste ouvert."); return false; }
  if (!(await saveTeamTemplate(e.team.org, e.team.sub, e.id, { name: e.name, description: e.team.description, source: root }))) return false;
  await closeEdit(root, e.id);
  return true;
}

/** « Abandonner » : l'équipe garde son modèle tel quel. */
export async function dropTemplateEdit(root: string) {
  const e = useStore.getState().templateEdit[root];
  if (!e?.team) return;
  if (!(await askConfirm({ title: t("Abandonner vos modifications de « {name} » ?", { name: e.name }), message: "Le modèle de l'équipe reste comme il était.", confirm: "Abandonner", danger: true }))) return;
  await closeEdit(root, e.id);
}

export async function removeTeamTemplate(org: string, sub: string | null, tpl: TemplateInfo) {
  if (!requireOnline()) return;
  if (!(await askConfirm({ title: t("Supprimer le modèle « {name} » ?", { name: tpl.name }), message: "Il disparaît pour toute l'équipe. Les projets déjà créés avec lui ne changent pas.", confirm: "Supprimer", danger: true }))) return;
  const list = await api.teamTemplateRemove(org, sub, tpl.id).catch((e) => { toast("error", errMsg(e)); return null; });
  if (!list) return;
  keep(org, sub, list);
  toast("success", t("Modèle « {name} » supprimé", { name: tpl.name }));
}

/** Copie dans « Mes modèles », pour changer le contenu sans toucher à celui de l'équipe. */
export async function copyTeamTemplate(tpl: TemplateInfo) {
  const id = await api.teamTemplateCopy(tpl.id).catch((e) => { toast("error", errMsg(e)); return null; });
  if (id) toast("success", t("« {name} » est copié dans « Mes modèles » : vous pouvez le modifier.", { name: tpl.name }), { label: "Ouvrir", run: () => useStore.setState({ modal: { type: "my-templates" } }) });
}
