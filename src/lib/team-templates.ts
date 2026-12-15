// « Nouveau projet » dans une équipe : ses modèles d'abord (ceux de la sous-équipe choisie, puis ceux de toute l'équipe).
import type { TemplateInfo } from "../api";

/** Équipe et sous-équipe d'un modèle (`team:<équipe>/typhive-equipe[-<sous-équipe>]:<dossier>`) ; null : pas un modèle d'équipe. */
export function templateSpace(id: string): { org: string; sub: string | null } | null {
  const m = /^team:([^/:]+)\/typhive-equipe(?:-([^:]+))?:[^:]+$/.exec(id);
  return m ? { org: m[1]!.toLowerCase(), sub: m[2] ?? null } : null;
}

/** Modèles à proposer en premier pour un projet de cette équipe, et tous les autres. */
export function splitTeamTemplates(all: TemplateInfo[], org: string, sub: string): { team: TemplateInfo[]; others: TemplateInfo[] } {
  if (!org) return { team: [], others: all };
  const space = (x: TemplateInfo) => { const s = templateSpace(x.id); return s?.org === org.toLowerCase() ? s : null; };
  const ofSub = sub ? all.filter((x) => space(x)?.sub === sub) : [];
  const ofTeam = all.filter((x) => space(x)?.sub === null);
  const team = [...ofSub, ...ofTeam];
  return { team, others: all.filter((x) => !team.includes(x)) };
}
