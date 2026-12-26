// Home page search: your projects, and those of your teams (already on the computer or only on GitHub).
import type { SubTeam, Team, TeamRepo } from "../api";
import { pathKey } from "./pinned";
import { searchProjects, type HomeProject } from "./covers";
import { teamProject } from "./team";
import { canEnter } from "./team-tree";

const simple = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const hit = (words: string[], text: string) => words.every((w) => simple(text).includes(w));

/** Your projects found by their name, their folder, or the name of their team. */
export function findProjects(list: HomeProject[], teams: Team[] | null | undefined, q: string): HomeProject[] {
  const words = simple(q).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const named = new Set(searchProjects(list, q));
  return list.filter((p) => named.has(p) || hit(words, `${p.label} ${teamProject(teams, p.root)?.team.login ?? ""}`));
}

export type TeamHit = { kind: "repo"; team: Team; repo: TeamRepo } | { kind: "sub"; team: Team; sub: SubTeam } | { kind: "team"; team: Team };

/** Teams, sub-teams and team projects found, without those already shown in "My projects" (`shown`) nor the trash. */
export function findInTeams(teams: Team[] | null | undefined, shown: string[], q: string): TeamHit[] {
  const words = simple(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const here = new Set(shown.map(pathKey));
  return (teams ?? []).flatMap((team): TeamHit[] => [
    ...(hit(words, team.login) ? [{ kind: "team" as const, team }] : []),
    ...(team.subteams ?? []).filter((s) => canEnter(s) && hit(words, `${s.name} ${team.login}`)).map((sub) => ({ kind: "sub" as const, team, sub })),
    ...team.repos.filter((r) => !r.trashed && !(r.local_path && here.has(pathKey(r.local_path))) && hit(words, `${r.name} ${r.description ?? ""} ${team.login}`)).map((repo) => ({ kind: "repo" as const, team, repo })),
  ]);
}
