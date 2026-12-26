/** Days spent in a team's trash (same number as KEEP_DAYS, team_trash.rs). */
export const TRASH_DAYS = 30;

/** Days left before erasing; 0: the 30 days have passed. `day` = YYYY-MM-DD. */
export function trashDaysLeft(day: string, now = Date.now()): number {
  const from = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(from)) return TRASH_DAYS; // unreadable date: we never hurry an erasure
  return Math.max(0, Math.min(TRASH_DAYS, TRASH_DAYS - Math.floor((now - from) / 86_400_000)));
}
