// Templates shared by a team or sub-team: read them, add some, change them, remove them, copy them.
// (Part of src/actions.ts: components always import from "../actions".) Stored by the engine in the team's
// private repository (team_templates.rs); a copy stays on the computer, usable offline.
import { api, errMsg, type TemplateInfo } from "../api";
import { t } from "../i18n";
import { askChoice, askConfirm, toast, useStore } from "../store";
import { guard, requireOnline } from "./base";
import { saveAll } from "./files";
import { closePane, openProjectAt } from "./projects";

export const templatesKey = (org: string, sub: string | null) => `${org.toLowerCase()}/${sub ?? ""}`;

const keep = (org: string, sub: string | null, list: TemplateInfo[]) =>
  useStore.setState((s) => ({ teamTemplates: { ...s.teamTemplates, [templatesKey(org, sub)]: list } }));

/** Shows at once the templates already known, then reads them again on GitHub. Returns the message if reading fails. */
export async function loadTeamTemplates(org: string, sub: string | null): Promise<string | null> {
  if (!useStore.getState().teamTemplates[templatesKey(org, sub)]) {
    const known = await api.teamTemplates(org, sub, false).catch(() => []);
    keep(org, sub, known);
  }
  if (!useStore.getState().online) return null;
  try { keep(org, sub, await api.teamTemplates(org, sub, true)); return null; } catch (e) { return errMsg(e); }
}

export interface TemplateForm { name: string; description: string; /** "mine:x", a project's folder, or `null`: keep the files */ source: string | null }

/** A single upload at a time per space: two templates added in quick succession do not get in each other's way. */
const queue = new Map<string, Promise<unknown>>();

/** Adds a template (`id` absent) or changes the existing one. Returns `true` if done. The upload continues while working. */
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

/** Template renamed: the team's projects marked with the old name (on this computer) follow, otherwise they would no longer find it. */
async function renameMarks(org: string, from: string, to: string) {
  const team = useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase());
  for (const r of team?.repos ?? []) {
    if (!r.local_path || (await api.projectTemplateGet(r.local_path).catch(() => null)) !== from) continue;
    await api.projectTemplateSet(r.local_path, to).catch(() => {});
    useStore.setState((s) => ({ templateOf: Object.fromEntries(Object.entries(s.templateOf).map(([k, v]) => [k, v === from && k.replace(/\\/g, "/").toLowerCase() === r.local_path!.replace(/\\/g, "/").toLowerCase() ? to : v])) }));
  }
}

/** "Edit": opens the template's files in the editor. The team keeps the old one until "Save for the team". */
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
  await api.teamTemplateForget(id).catch(() => {}); // folder still busy: "Edit" will offer to resume, nothing serious
};

/** "Save for the team": sends the modified files, then closes the template. On failure, it stays open. */
export async function shareTemplateEdit(root: string): Promise<boolean> {
  const e = useStore.getState().templateEdit[root];
  if (!e?.team) return false;
  if (!(await saveAll(root))) { toast("error", "Certaines modifications n'ont pas pu être enregistrées : le modèle reste ouvert."); return false; }
  if (!(await saveTeamTemplate(e.team.org, e.team.sub, e.id, { name: e.name, description: e.team.description, source: root }))) return false;
  await closeEdit(root, e.id);
  return true;
}

/** "Discard": the team keeps its template as is. */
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

/** Copy into "My templates", to change the content without touching the team's. */
export async function copyTeamTemplate(tpl: TemplateInfo) {
  const id = await api.teamTemplateCopy(tpl.id).catch((e) => { toast("error", errMsg(e)); return null; });
  if (id) toast("success", t("« {name} » est copié dans « Mes modèles » : vous pouvez le modifier.", { name: tpl.name }), { label: "Ouvrir", run: () => useStore.setState({ modal: { type: "my-templates" } }) });
}
