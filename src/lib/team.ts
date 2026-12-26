// "Team" space: small rules without side effects (reminder dates, name of a project on GitHub…), tested alone.
import type { People, Reminder, SubTeam, Team, TeamRepo } from "../api";
import { pathKey } from "./pinned";
import { isInvolved } from "./team-tree";

/** Today's date "YYYY-MM-DD", in the computer's time (not UTC: a reminder "for today" follows the user's clock). */
export function todayIso(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Adds days to a "YYYY-MM-DD" date. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return todayIso(new Date(y!, m! - 1, d! + days));
}

export type DueState = "late" | "today" | "tomorrow" | "later" | "none";

/** Where the due date of a reminder stands relative to today. */
export function dueState(due: string | null | undefined, today: string): DueState {
  if (!due) return "none";
  if (due < today) return "late";
  if (due === today) return "today";
  if (due === addDays(today, 1)) return "tomorrow";
  return "later";
}

export interface DueReminder { org: string; sub: string | null; label: string | null; reminder: Reminder; state: DueState }

/** Same GitHub login (it is case-insensitive). */
export const sameLogin = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export interface PlacedReminder { org: string; sub: string | null; label: string | null; reminder: Reminder }

/** All the reminders of the teams and sub-teams that concern the person. */
function everyReminder(teams: Team[]): PlacedReminder[] {
  const of = (org: string, sub: string | null, label: string | null, list: Reminder[]) => list.map((reminder) => ({ org, sub, label, reminder }));
  return teams.flatMap((t) => [
    ...of(t.login, null, null, t.reminders ?? []),
    ...(t.subteams ?? []).filter(isInvolved).flatMap((s) => of(t.login, s.slug, s.parent ? `${s.parent} › ${s.name}` : s.name, s.reminders ?? [])),
  ]);
}

/**
 * Reminders to announce in the bell: not done yet, late, for today or for tomorrow. Assigned to someone, a
 * reminder is only announced to that person; the one who assigned it only hears of it if it is late.
 */
export function dueReminders(teams: Team[], today: string, me: string | null = null): DueReminder[] {
  return everyReminder(teams).flatMap((x) => {
    const r = x.reminder, state = dueState(r.due, today);
    if (r.done_by || state === "none" || state === "later") return [];
    if (r.assignee && !sameLogin(r.assignee, me) && !(sameLogin(r.author, me) && state === "late")) return [];
    return [{ ...x, state }];
  });
}

/** What others assigned to me and is not done. */
export const givenToMe = (teams: Team[], me: string) => everyReminder(teams).filter(({ reminder: r }) => !r.done_by && sameLogin(r.assignee, me) && !sameLogin(r.author, me));

/** Beyond this, something done is no longer news (Typhiv opened after a long holiday, new computer). */
const NEWS_DAYS = 7;
/** What I assigned and someone else has just done. */
export const doneForMe = (teams: Team[], me: string, now: number) => everyReminder(teams).filter(({ reminder: r }) =>
  !!r.assignee && !!r.done_by && sameLogin(r.author, me) && !sameLogin(r.done_by, me) && now - Date.parse(r.done_at ?? "") < NEWS_DAYS * 86_400_000);

/** The team project open in this folder, and its sub-teams; `null`: it is not a (known) team project. */
export function teamProject(teams: Team[] | null | undefined, root: string): { team: Team; repo: TeamRepo; subs: SubTeam[] } | null {
  const key = pathKey(root);
  for (const team of teams ?? []) {
    const repo = team.repos.find((r) => r.local_path && pathKey(r.local_path) === key);
    if (repo) return { team, repo, subs: team.subteams.filter((s) => s.repos.some((x) => x.toLowerCase() === repo.full_name.toLowerCase())) };
  }
  return null;
}

/**
 * Where to write a request made to `login` for this project: the project's sub-team if you are both in it (the rest
 * of the team does not have to see it), otherwise the whole team.
 */
export function spaceFor(p: { subs: SubTeam[] }, people: People | undefined, login: string): string | null {
  return p.subs.find((s) => isInvolved(s) && people?.subteams[s.slug]?.some((x) => sameLogin(x.login, login)))?.slug ?? null;
}

/** Does the reminder still exist, not done? (`undefined` = we do not know: team or sub-team not read yet) */
export function reminderStillOpen(teams: Team[] | null, org: string, id: string, sub: string | null = null): boolean | undefined {
  if (!teams) return undefined;
  const t = teams.find((x) => x.login.toLowerCase() === org.toLowerCase());
  if (!t) return undefined;
  const list = sub ? t.subteams?.find((x) => x.slug === sub)?.reminders : t.reminders;
  if (!list) return undefined;
  const r = list.find((x) => x.id === id);
  return !!r && !r.done_by;
}

/**
 * GitHub repository name derived from a project's name: GitHub only accepts unaccented letters, digits, "-", "_" and ".".
 * "Mémoire de fin d'études" → "Memoire-de-fin-d-etudes".
 */
export function repoNameFrom(name: string): string {
  const s = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[œŒ]/g, (c) => (c === "œ" ? "oe" : "OE"))
    .replace(/[æÆ]/g, (c) => (c === "æ" ? "ae" : "AE"))
    .replace(/ß/g, "ss")
    .replace(/[øØłŁđĐ]/g, (c) => ({ ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D" })[c] ?? "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 100)
    .replace(/[-.]+$/g, "");
  return s || "projet";
}

/** Due date for display, in the interface language ("ven. 12 déc."). */
export function shortDate(iso: string, locale: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}
