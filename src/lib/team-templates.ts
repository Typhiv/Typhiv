// "New project" in a team: its templates first (those of the chosen sub-team, then those of the whole team).
import type { TemplateInfo } from "../api";

/** Team and sub-team of a template (`team:<team>/typhive-equipe[-<sub-team>]:<folder>`); null: not a team template. */
export function templateSpace(id: string): { org: string; sub: string | null } | null {
  const m = /^team:([^/:]+)\/typhive-equipe(?:-([^:]+))?:[^:]+$/.exec(id);
  return m ? { org: m[1]!.toLowerCase(), sub: m[2] ?? null } : null;
}

/** Templates to offer first for a project of this team, and all the others. */
export function splitTeamTemplates(all: TemplateInfo[], org: string, sub: string): { team: TemplateInfo[]; others: TemplateInfo[] } {
  if (!org) return { team: [], others: all };
  const space = (x: TemplateInfo) => { const s = templateSpace(x.id); return s?.org === org.toLowerCase() ? s : null; };
  const ofSub = sub ? all.filter((x) => space(x)?.sub === sub) : [];
  const ofTeam = all.filter((x) => space(x)?.sub === null);
  const team = [...ofSub, ...ofTeam];
  return { team, others: all.filter((x) => !team.includes(x)) };
}
