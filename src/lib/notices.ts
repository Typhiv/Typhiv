// Teamwork notifications: "X added a version" and "X is working on such a file".
// Useful only as long as one has not synchronised: they then disappear on their own.
import type { Notice } from "../store";

type ClaimInfo = { who: string; since: string; login?: string };

/**
 * Notifications to keep:
 * - an announcement of new versions disappears as soon as the project has nothing left to pull;
 * - a claim announcement disappears if the claim was removed in the meantime;
 * - a team reminder disappears as soon as it is done (or deleted), by you or a colleague;
 * - a discussion announcement disappears as soon as the topic was read (up to that activity or further).
 * Project closed or state unknown: it is kept.
 */
export function freshNotices(
  notices: Notice[],
  behindOf: (root: string) => number | undefined,
  claimsOf: (root: string) => Record<string, ClaimInfo> | undefined = () => undefined,
  reminderOpen: (org: string, id: string, sub: string | null) => boolean | undefined = () => undefined,
  topicSeen: (org: string, sub: string | null, number: number, updated: string) => boolean = () => false,
): Notice[] {
  return notices.filter((n) => {
    if (n.kind === "reminder" && n.org && n.reminderId) return reminderOpen(n.org, n.reminderId, n.sub ?? null) !== false;
    if (n.kind === "topic" && n.org && n.topic) return !topicSeen(n.org, n.sub ?? null, n.topic.number, n.topic.updated);
    if (!n.root) return true;
    if (n.kind === "commits") return behindOf(n.root) !== 0;
    if (n.kind === "claim" && n.path) { const c = claimsOf(n.root); return !c || !!c[n.path]; }
    return true;
  });
}

/**
 * New claims by OTHER people between two reads. First read (`before` unknown): nothing,
 * so as not to announce already old claims on opening.
 */
export function newClaims(before: Record<string, ClaimInfo> | undefined, after: Record<string, ClaimInfo>, isMine: (c: ClaimInfo) => boolean): [string, ClaimInfo][] {
  if (!before) return [];
  return Object.entries(after).filter(([path, c]) => {
    const old = before[path];
    const changed = !old || old.since !== c.since || old.who !== c.who || (old.login ?? "") !== (c.login ?? "");
    return changed && !isMine(c);
  });
}

/** Removes the team notifications of a project (after a successful synchronisation). Invitations stay. */
export const withoutTeamNotices = (notices: Notice[], root: string) => notices.filter((n) => n.kind === "invitation" || n.root !== root);
