// Espace « Équipe » : petites règles sans effet de bord (dates des rappels, nom d'un projet sur GitHub…), testées seules.
import type { People, Reminder, SubTeam, Team, TeamRepo } from "../api";
import { pathKey } from "./pinned";
import { isInvolved } from "./team-tree";

/** Date du jour « AAAA-MM-JJ », à l'heure de l'ordinateur (pas en UTC : un rappel « pour aujourd'hui » suit l'horloge de l'utilisateur). */
export function todayIso(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Ajoute des jours à une date « AAAA-MM-JJ ». */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return todayIso(new Date(y!, m! - 1, d! + days));
}

export type DueState = "late" | "today" | "tomorrow" | "later" | "none";

/** Où en est l'échéance d'un rappel par rapport à aujourd'hui. */
export function dueState(due: string | null | undefined, today: string): DueState {
  if (!due) return "none";
  if (due < today) return "late";
  if (due === today) return "today";
  if (due === addDays(today, 1)) return "tomorrow";
  return "later";
}

export interface DueReminder { org: string; sub: string | null; label: string | null; reminder: Reminder; state: DueState }

/** Même identifiant GitHub (il ne distingue pas les majuscules). */
export const sameLogin = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export interface PlacedReminder { org: string; sub: string | null; label: string | null; reminder: Reminder }

/** Tous les rappels des équipes et sous-équipes qui concernent la personne. */
function everyReminder(teams: Team[]): PlacedReminder[] {
  const of = (org: string, sub: string | null, label: string | null, list: Reminder[]) => list.map((reminder) => ({ org, sub, label, reminder }));
  return teams.flatMap((t) => [
    ...of(t.login, null, null, t.reminders ?? []),
    ...(t.subteams ?? []).filter(isInvolved).flatMap((s) => of(t.login, s.slug, s.parent ? `${s.parent} › ${s.name}` : s.name, s.reminders ?? [])),
  ]);
}

/**
 * Rappels à annoncer dans la cloche : pas encore faits, en retard, pour aujourd'hui ou pour demain. Confié à quelqu'un, un
 * rappel n'est annoncé qu'à cette personne ; celle qui l'a confié ne l'apprend que s'il est en retard.
 */
export function dueReminders(teams: Team[], today: string, me: string | null = null): DueReminder[] {
  return everyReminder(teams).flatMap((x) => {
    const r = x.reminder, state = dueState(r.due, today);
    if (r.done_by || state === "none" || state === "later") return [];
    if (r.assignee && !sameLogin(r.assignee, me) && !(sameLogin(r.author, me) && state === "late")) return [];
    return [{ ...x, state }];
  });
}

/** Ce que les autres m'ont confié et qui n'est pas fait. */
export const givenToMe = (teams: Team[], me: string) => everyReminder(teams).filter(({ reminder: r }) => !r.done_by && sameLogin(r.assignee, me) && !sameLogin(r.author, me));

/** Au-delà, une chose faite n'est plus une nouvelle (Typhiv ouvert après de longues vacances, nouvel ordinateur). */
const NEWS_DAYS = 7;
/** Ce que j'ai confié et qu'un autre vient de faire. */
export const doneForMe = (teams: Team[], me: string, now: number) => everyReminder(teams).filter(({ reminder: r }) =>
  !!r.assignee && !!r.done_by && sameLogin(r.author, me) && !sameLogin(r.done_by, me) && now - Date.parse(r.done_at ?? "") < NEWS_DAYS * 86_400_000);

/** Le projet d'équipe ouvert dans ce dossier, et ses sous-équipes ; `null` : ce n'est pas un projet d'équipe (connu). */
export function teamProject(teams: Team[] | null | undefined, root: string): { team: Team; repo: TeamRepo; subs: SubTeam[] } | null {
  const key = pathKey(root);
  for (const team of teams ?? []) {
    const repo = team.repos.find((r) => r.local_path && pathKey(r.local_path) === key);
    if (repo) return { team, repo, subs: team.subteams.filter((s) => s.repos.some((x) => x.toLowerCase() === repo.full_name.toLowerCase())) };
  }
  return null;
}

/**
 * Où écrire une demande faite à `login` pour ce projet : la sous-équipe du projet si vous en êtes tous les deux (le reste
 * de l'équipe n'a pas à la voir), sinon toute l'équipe.
 */
export function spaceFor(p: { subs: SubTeam[] }, people: People | undefined, login: string): string | null {
  return p.subs.find((s) => isInvolved(s) && people?.subteams[s.slug]?.some((x) => sameLogin(x.login, login)))?.slug ?? null;
}

/** Le rappel existe-t-il encore, non fait ? (`undefined` = on ne sait pas : équipe ou sous-équipe pas encore lue) */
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
 * Nom de dépôt GitHub tiré du nom d'un projet : GitHub n'accepte que lettres sans accent, chiffres, « - », « _ » et « . ».
 * « Mémoire de fin d'études » → « Memoire-de-fin-d-etudes ».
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

/** Date d'une échéance pour l'affichage, dans la langue de l'interface (« ven. 12 déc. »). */
export function shortDate(iso: string, locale: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
}
