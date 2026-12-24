/** Jours passés dans la corbeille d'une équipe (même nombre que KEEP_DAYS, team_trash.rs). */
export const TRASH_DAYS = 30;

/** Jours restants avant l'effacement ; 0 : les 30 jours sont passés. `day` = AAAA-MM-JJ. */
export function trashDaysLeft(day: string, now = Date.now()): number {
  const from = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(from)) return TRASH_DAYS; // date illisible : on ne presse jamais un effacement
  return Math.max(0, Math.min(TRASH_DAYS, TRASH_DAYS - Math.floor((now - from) / 86_400_000)));
}
