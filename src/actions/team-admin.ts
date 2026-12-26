// Tools of a team administrator: members, sub-teams, projects assigned to a sub-team.
// (Part of src/actions.ts: components always import from "../actions".) GitHub checks permissions at
// each request; the "manage the team" permission is asked for only once, at the first change.
import { api, errMsg, type OrgDone, type OrgOp, type SubTeam } from "../api";
import { t } from "../i18n";
import { TRASH_DAYS } from "../lib/team-trash";
import { buildTeamTree, childrenOf } from "../lib/team-tree";
import { askConfirm, toast, useStore } from "../store";
import { requireOnline } from "./base";
import { loadPeople, loadTeams, openTeams, openTrash, sendOutbox } from "./team";

export const SHOW_UP_MS = [1000, 2000, 4000]; // new reads, if the sub-team does not appear yet
const allowed = new Set<string>(); // accounts whose permission was already checked

/** Is the GitHub permission there? Otherwise, explains and offers to grant it. */
async function mayManage(): Promise<boolean> {
  const login = useStore.getState().user?.login;
  if (!login || !requireOnline()) return false;
  if (allowed.has(login)) return true;
  const ok = await api.teamCanManage().catch((e) => { toast("error", errMsg(e)); return null; });
  if (ok === null) return false;
  if (ok) { allowed.add(login); return true; }
  const go = await askConfirm({
    title: "Une autorisation de plus",
    message: "Pour gérer les membres et les sous-équipes, GitHub demande votre accord une seule fois. Une page GitHub va s'ouvrir avec un code à recopier ; revenez ensuite ici et refaites votre changement.",
    confirm: "Donner l'autorisation",
  });
  if (go) useStore.setState({ modal: { type: "login", extra: "admin:org" } });
  return false;
}

/** Reads the team again after a change (a read already in progress may have started before: we do another one). */
async function reread(org: string) {
  await loadTeams(false);
  await loadTeams(true);
  await loadPeople(org, true);
}

/**
 * Requests a change from GitHub, then reads the team again. `null`: nothing was done (the message is already
 * displayed). `manage` false: the change only affects a project, the permission to manage the team is not
 * necessary.
 */
export async function changeTeam(org: string, op: OrgOp, manage = true): Promise<OrgDone | null> {
  if (!(manage ? await mayManage() : requireOnline())) return null;
  const done = await api.teamAdmin(org, op).catch((e) => { toast("error", errMsg(e)); return null; });
  if (!done) return null;
  await reread(org);
  // GitHub sometimes takes a few seconds to show a new or renamed sub-team: without this, the page thought it was gone.
  if (op.kind === "create_team" || op.kind === "edit_team" || op.kind === "restore_team") {
    for (const wait of SHOW_UP_MS) {
      if (!done.sub || findSub(org, done.sub)) break;
      await new Promise((r) => setTimeout(r, wait));
      await reread(org);
    }
  }
  return done;
}

const findSub = (org: string, sub: string): SubTeam | undefined =>
  useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase())?.subteams.find((s) => s.slug === sub);

/** Invites someone into the team (login or e-mail), or adds them to a sub-team. */
export async function addMember(org: string, sub: string | null, who: string, admin = false): Promise<boolean> {
  const done = await changeTeam(org, sub ? { kind: "add_to_team", sub, login: who } : { kind: "set_member", who, admin });
  if (!done) return false;
  toast("success", done.pending ? t("Invitation envoyée à {who} : la personne doit l'accepter.", { who }) : t("{who} a été ajouté.", { who }));
  return true;
}

export async function setAdmin(org: string, login: string, admin: boolean) {
  if (admin && !(await askConfirm({ title: "Nommer administrateur ?", message: t("{who} pourra tout faire dans l'équipe : voir et supprimer tous les projets, ajouter et retirer des membres, y compris vous.", { who: login }), confirm: "Nommer administrateur" }))) return;
  if (await changeTeam(org, { kind: "set_member", who: login, admin })) toast("success", "Rôle mis à jour");
}

/** Makes a person a maintainer of the sub-team (or not): they manage its templates, and its members on GitHub. */
export async function setManager(org: string, sub: string, who: string, manager: boolean) {
  if (await changeTeam(org, { kind: "set_team_role", sub, login: who, manager })) toast("success", "Rôle mis à jour");
}

export async function removeMember(org: string, sub: string | null, login: string) {
  const message = sub
    ? t("{who} ne verra plus ce qui est réservé à cette sous-équipe, mais reste dans l'équipe.", { who: login })
    : t("{who} n'aura plus accès à l'équipe, à ses sous-équipes ni à ses projets privés. Les copies déjà sur son ordinateur y restent.", { who: login });
  if (!(await askConfirm({ title: sub ? "Retirer de la sous-équipe ?" : "Retirer de l'équipe ?", message, confirm: "Retirer", danger: true }))) return;
  if (await changeTeam(org, sub ? { kind: "remove_from_team", sub, login } : { kind: "remove_member", login })) toast("success", t("{who} a été retiré.", { who: login }));
}

export async function cancelInvite(org: string, id: number) {
  if (await changeTeam(org, { kind: "cancel_invitation", id })) toast("success", "Invitation annulée");
}

export interface SubteamForm { name: string; description: string; parent: string | null; secret: boolean }

/** Creates a sub-team, or changes its name, description and place. Returns `true` if everything is done. */
export async function saveSubteam(org: string, sub: string | null, f: SubteamForm): Promise<boolean> {
  const name = f.name.trim(), description = f.description.trim();
  if (!sub) {
    const done = await changeTeam(org, { kind: "create_team", name, description, parent: f.parent, secret: f.secret });
    if (!done) return false;
    openTeams(org, done.sub);
    toast("success", t("Sous-équipe « {name} » créée. Ajoutez-y des membres et des projets.", { name }));
    return true;
  }
  const old = findSub(org, sub);
  if (!old) { toast("error", "Cette sous-équipe n'existe plus : actualisez la liste."); return false; }
  let slug = sub;
  if (old.name !== name || (old.description ?? "") !== description) {
    if (useStore.getState().outbox.some((x) => x.sub === sub && x.org.toLowerCase() === org.toLowerCase())) await sendOutbox(); // what is pending leaves under the old name
    const done = await changeTeam(org, { kind: "edit_team", sub, name, description });
    if (!done) return false;
    slug = done.sub ?? sub;
    openTeams(org, slug);
  }
  if ((old.parent_slug ?? null) !== f.parent && !(await changeTeam(org, { kind: "move_team", sub: slug, parent: f.parent }))) return false;
  toast("success", "Sous-équipe mise à jour");
  return true;
}

export async function deleteSubteam(org: string, sub: string) {
  const s = findSub(org, sub);
  const list = useStore.getState().teams?.teams.find((x) => x.login.toLowerCase() === org.toLowerCase())?.subteams ?? [];
  if (!s) return;
  const tree = buildTeamTree(list);
  const inside: string[] = [];
  const walk = (slug: string) => { for (const k of childrenOf(tree, slug)) { inside.push(k.name); walk(k.slug); } };
  walk(sub);
  const message = [
    inside.length ? t("Les sous-équipes qu'elle contient seront supprimées avec elle : {names}.", { names: inside.join(", ") }) : "",
    t("Les projets et les membres restent dans l'équipe. La sous-équipe reste {n} jours dans la corbeille de Typhiv, où un administrateur peut la remettre avec ses membres, ses projets confiés, ses rappels et ses discussions.", { n: TRASH_DAYS }),
  ].filter(Boolean).join(" ");
  if (!(await askConfirm({ title: t("Supprimer la sous-équipe « {name} » ?", { name: s.name }), message, confirm: "Mettre à la corbeille", danger: true, typed: s.name }))) return;
  if (!(await changeTeam(org, { kind: "delete_team", sub }))) return;
  openTeams(org, s.parent_slug);
  toast("success", t("La sous-équipe « {name} » est dans la corbeille", { name: s.name }), { label: "Voir la corbeille", run: () => openTrash() });
}

/** Assigns a project to a sub-team, or changes what it can do there. */
export async function giveProject(org: string, sub: string, repo: string, write: boolean): Promise<boolean> {
  const done = await changeTeam(org, { kind: "give_project", sub, repo, write });
  if (done) toast("success", write ? "Projet confié à la sous-équipe (elle peut le modifier)" : "Projet confié à la sous-équipe (lecture seule)");
  return !!done;
}

export async function takeProject(org: string, sub: string, repo: string) {
  if (!(await askConfirm({ title: "Retirer ce projet de la sous-équipe ?", message: t("« {repo} » n'est pas supprimé : il reste dans l'équipe. Les membres de la sous-équipe n'y auront plus accès par elle.", { repo }), confirm: "Retirer", danger: true }))) return;
  if (await changeTeam(org, { kind: "take_project", sub, repo })) toast("success", "Projet retiré de la sous-équipe");
}
