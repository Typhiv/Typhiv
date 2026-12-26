// Trash of a team: projects and sub-teams deleted by an administrator, kept 30 days on GitHub.
// The engine (team_trash.rs) checks with GitHub that the person is an administrator; here, the questions and messages.
import { api, errMsg, type Team, type TeamRepo } from "../api";
import { t } from "../i18n";
import { TRASH_DAYS, trashDaysLeft } from "../lib/team-trash";
import { askConfirm, toast, useStore } from "../store";
import { changeTeam } from "./team-admin";
import { openTrash } from "./team";

const SEE = { label: "Voir la corbeille", run: () => openTrash() };
const orgOf = (r: TeamRepo) => r.full_name.split("/")[0]!;

/** Sends a team project to the trash (its name must be copied). */
export async function trashTeamProject(repo: TeamRepo) {
  const ok = await askConfirm({
    title: t("Supprimer « {name} » de l'équipe ?", { name: repo.name }),
    message: t("Le projet disparaît de la liste de l'équipe, pour tout le monde, et plus personne ne peut y envoyer de version. Il reste {n} jours dans la corbeille de Typhiv, où un administrateur peut le remettre ; ensuite, il est effacé de GitHub.\n\nLes copies déjà présentes sur les ordinateurs ne sont pas touchées.", { n: TRASH_DAYS }),
    confirm: "Mettre à la corbeille",
    danger: true,
    typed: repo.name,
  });
  if (!ok) return;
  if (await changeTeam(orgOf(repo), { kind: "trash_project", repo: repo.name }, false)) toast("success", t("« {name} » est dans la corbeille de l'équipe", { name: repo.name }), SEE);
}

export async function restoreTeamProject(repo: TeamRepo) {
  if (await changeTeam(orgOf(repo), { kind: "restore_project", repo: repo.name }, false)) toast("success", t("« {name} » est revenu dans l'équipe", { name: repo.name }));
}

export async function restoreSubteam(org: string, repo: string, name: string) {
  const done = await changeTeam(org, { kind: "restore_team", repo });
  if (!done) return;
  if (!done.problems?.length) toast("success", t("La sous-équipe « {name} » est revenue, avec ses membres et ses projets", { name }));
  else toast("info", `${t("La sous-équipe « {name} » est revenue, sauf :", { name })}\n${done.problems.map((p) => `• ${t(p)}`).join("\n")}`, undefined, { sticky: true });
}

/** Erases forever. GitHub asks for one more permission, only once. */
export async function purgeTeamTrash(org: string, repo: string) {
  const can = await api.githubCanDelete().catch((e) => { toast("error", errMsg(e)); return null; });
  if (can === null) return;
  if (!can) {
    const go = await askConfirm({
      title: "Une autorisation de plus",
      message: "Pour effacer un projet pour toujours, GitHub demande votre accord une seule fois. Une page GitHub va s'ouvrir avec un code à recopier ; revenez ensuite dans la corbeille.",
      confirm: "Donner l'autorisation",
    });
    if (go) useStore.setState({ modal: { type: "login", extra: "delete_repo", back: true } });
    return;
  }
  if (await changeTeam(org, { kind: "purge_trash", repo, expired: false }, false)) toast("success", "Effacé pour toujours");
}

const tried = new Set<string>();
/**
 * Cleanup: what has passed its 30 days is erased, only by an administrator who already granted the permission
 * to erase. The engine reads the date again on GitHub before erasing. One attempt per project and per Typhiv
 * launch.
 */
export async function sweepTeamTrash(teams: Team[], now = Date.now()) {
  if (!useStore.getState().online) return;
  const old = teams.filter((x) => x.owner).flatMap((x) => [...(x.trash ?? []).map((r) => ({ org: x.login, repo: r.name, day: r.trashed })), ...(x.trash_teams ?? []).map((r) => ({ org: x.login, repo: r.repo, day: r.trashed }))])
    .filter((x) => x.day && trashDaysLeft(x.day, now) <= 0 && !tried.has(`${x.org}/${x.repo}/${x.day}`));
  if (!old.length || !(await api.githubCanDelete().catch(() => false))) return;
  for (const x of old) {
    tried.add(`${x.org}/${x.repo}/${x.day}`);
    await api.teamAdmin(x.org, { kind: "purge_trash", repo: x.repo, expired: true }).catch(() => {}); // the "Erase" button is still there
  }
}
