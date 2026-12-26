// Team discussions: spaces (the whole team or a sub-team), "unread" topics, without side effects.
// The names of the technical repositories follow exactly those of the engine (crates/typhive-core/src/team.rs: space_repo,
// topic_key).
import type { Reminder, SubTeam, Team, TeamRepo, Topic } from "../api";
import { canEnter, isInvolved } from "./team-tree";

export const TEAM_REPO = "typhive-equipe";

/** Technical repository of a space: the whole team (`null`) or a sub-team. */
export function spaceRepo(sub: string | null | undefined): string {
  if (!sub) return TEAM_REPO;
  return `${TEAM_REPO}-${sub}`.slice(0, 100).replace(/[-.]+$/, "");
}

/** Key of a topic ("team/repository#number"), the same as the engine's. */
export function topicKey(org: string, sub: string | null | undefined, n: number): string {
  return `${org.toLowerCase()}/${spaceRepo(sub)}#${n}`;
}

/** Key of a space, to know whether it was read at least once. */
export const spaceKey = (org: string, sub: string | null | undefined) => `space:${org.toLowerCase()}/${spaceRepo(sub)}`;

export interface Space {
  org: string;
  /** Sub-team (GitHub identifier), `null` = the whole team. */
  sub: string | null;
  /** Displayed name of the sub-team ("Rédaction", "Rédaction › Figures"), `null` = the whole team. */
  label: string | null;
  topics: Topic[];
}

export const subLabel = (s: SubTeam) => (s.parent ? `${s.parent} › ${s.name}` : s.name);

/** Discussion spaces that concern the person: each organisation, then the teams they belong to. */
export function allSpaces(teams: Team[]): Space[] {
  return teams.flatMap((t) => [
    { org: t.login, sub: null, label: null, topics: t.topics ?? [] },
    ...(t.subteams ?? []).filter(isInvolved).map((s) => ({ org: t.login, sub: s.slug, label: subLabel(s), topics: s.topics ?? [] })),
  ]);
}

/** "Already read": key of a topic → date of the last activity seen; key of a space → date of first read. */
export type Seen = Record<string, string>;

/**
 * First visit to a space: all its existing topics are considered read (old discussions are not
 * announced all at once). Returns `null` if nothing changed.
 */
export function baseline(seen: Seen, spaces: Space[], now: string): Seen | null {
  let out: Seen | null = null;
  for (const sp of spaces) {
    const k = spaceKey(sp.org, sp.sub);
    if (seen[k]) continue;
    out ??= { ...seen };
    out[k] = now;
    for (const t of sp.topics) out[topicKey(sp.org, sp.sub, t.number)] = t.updated;
  }
  return out;
}

/** Has the topic moved since it was last seen? (Space never read: no, see `baseline`.) */
export function isUnread(seen: Seen, org: string, sub: string | null, t: Topic): boolean {
  if (!seen[spaceKey(org, sub)]) return false;
  const last = seen[topicKey(org, sub, t.number)];
  return !last || t.updated > last;
}

/** Unread topics of all the spaces (open or closed). */
export function unreadTopics(seen: Seen, spaces: Space[]): { space: Space; topic: Topic }[] {
  return spaces.flatMap((space) => space.topics.filter((t) => isUnread(seen, space.org, space.sub, t)).map((topic) => ({ space, topic })));
}

/** Number of unread topics of a space. */
export const unreadCount = (seen: Seen, space: Space) => space.topics.filter((t) => isUnread(seen, space.org, space.sub, t)).length;

/** Marks a topic as read up to its date of last activity (never backwards). */
export function markSeen(seen: Seen, org: string, sub: string | null, t: Topic): Seen {
  const k = topicKey(org, sub, t.number);
  if (seen[k] && seen[k]! >= t.updated) return seen;
  return { ...seen, [k]: t.updated };
}

/** Adds or replaces a topic, the most recently active first (like the engine: upsert_topic). */
export function upsertTopic(list: Topic[], t: Topic): Topic[] {
  return [...list.filter((x) => x.number !== t.number), t].sort((a, b) => (a.updated === b.updated ? b.number - a.number : a.updated < b.updated ? 1 : -1));
}

/** A displayed space: the whole team or a sub-team, with its reminders, discussions and projects. */
export interface SpaceView extends Space {
  reminders: Reminder[];
  reminders_error: string | null;
  topics_error: string | null;
  repos: TeamRepo[];
}

/** Spaces of an organisation: everyone first, then each team one can enter. */
export function teamSpaces(team: Team): SpaceView[] {
  const byName = new Map(team.repos.map((r) => [r.full_name.toLowerCase(), r]));
  return [
    { org: team.login, sub: null, label: null, topics: team.topics ?? [], topics_error: team.topics_error ?? null, reminders: team.reminders, reminders_error: team.reminders_error, repos: team.repos },
    ...(team.subteams ?? []).filter(canEnter).map((s) => ({
      org: team.login, sub: s.slug, label: subLabel(s), topics: s.topics ?? [], topics_error: s.topics_error ?? null,
      reminders: s.reminders ?? [], reminders_error: s.reminders_error ?? null,
      repos: (s.repos ?? []).map((n) => byName.get(n.toLowerCase())).filter((r): r is TeamRepo => !!r),
    })),
  ];
}
