// Organisation chart of a GitHub organisation: teams and sub-teams arranged in a tree, with what the signed-in person
// can open or not. Small rules without side effects, tested alone (team-tree.test.ts).
import type { SubTeam, Team } from "../api";

/** Can one enter this team? (otherwise GitHub only shows its name) */
export const canEnter = (s: SubTeam) => s.access !== "none";
/** Does the team concern the person (member, directly or through a sub-team)? Its reminders and messages are announced. */
export const isInvolved = (s: SubTeam) => (s.access ?? "member") === "member" || s.access === "inherited";

export interface TreeNode { team: SubTeam; children: TreeNode[]; depth: number }

const byName = (a: SubTeam, b: SubTeam) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });

/** Tree of teams. A team whose parent is not visible is at the top level; none disappears. */
export function buildTeamTree(list: SubTeam[]): TreeNode[] {
  const known = new Set(list.map((s) => s.slug));
  const placed = new Set<string>();
  const parentOf = (s: SubTeam) => (s.parent_slug && s.parent_slug !== s.slug && known.has(s.parent_slug) ? s.parent_slug : null);
  const grow = (parent: string | null, depth: number): TreeNode[] =>
    list.filter((s) => parentOf(s) === parent && !placed.has(s.slug)).sort(byName).map((team) => {
      placed.add(team.slug);
      return { team, depth, children: grow(team.slug, depth + 1) };
    });
  const tree = grow(null, 0);
  // Inconsistent data (two teams containing each other): they are shown anyway, flat.
  for (const s of list) if (!placed.has(s.slug)) { placed.add(s.slug); tree.push({ team: s, depth: 0, children: [] }); }
  return tree;
}

const simple = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export interface TreeFilter { text: string; mine: boolean }

/** Keeps the teams searched for, and those containing them (to keep the path visible). */
export function filterTree(tree: TreeNode[], f: TreeFilter): TreeNode[] {
  const q = simple(f.text.trim());
  if (!q && !f.mine) return tree;
  return tree.flatMap((n) => {
    const children = filterTree(n.children, f);
    const hit = (!q || simple(`${n.team.name} ${n.team.description ?? ""}`).includes(q)) && (!f.mine || isInvolved(n.team));
    return hit || children.length ? [{ ...n, children }] : [];
  });
}

/** Path of a team, from the largest to itself ("Rédaction", "Chapitre 2", "Figures"). */
export function pathTo(list: SubTeam[], slug: string): SubTeam[] {
  const out: SubTeam[] = [];
  let cur = list.find((s) => s.slug === slug);
  while (cur && !out.includes(cur)) {
    out.unshift(cur);
    const up: string | null = cur.parent_slug;
    cur = up ? list.find((s) => s.slug === up) : undefined;
  }
  return out;
}

/** Teams contained directly in this one (`null`: top level of the organisation). */
export const childrenOf = (tree: TreeNode[], slug: string | null): SubTeam[] => {
  if (slug === null) return tree.map((n) => n.team);
  for (const n of tree) {
    if (n.team.slug === slug) return n.children.map((c) => c.team);
    const deep = childrenOf(n.children, slug);
    if (deep.length) return deep;
  }
  return [];
};

/**
 * Where can a sub-team be placed? Anywhere, except in itself, in what it contains, and in a secret
 * sub-team (GitHub rule). `slug` = `null`: a new one.
 */
export const possibleParents = (tree: TreeNode[], slug: string | null): TreeNode[] =>
  tree.flatMap((n) => (n.team.slug === slug ? [] : [...(n.team.secret ? [] : [n]), ...possibleParents(n.children, slug)]));

/** Initials of a team for its badge: "Comité de lecture" → "CL", "Rédaction" → "Ré". */
export function teamInitials(name: string): string {
  const words = name.split(/[\s_\-–—/.]+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const big = words.filter((w) => w.length > 2 || /^[\p{Lu}\p{N}]/u.test(w));
  const use = big.length >= 2 ? big : words;
  if (!use.length) return "?";
  if (use.length === 1) { const c = [...use[0]!]; return c[0]!.toUpperCase() + (c[1] ?? ""); }
  return ([...use[0]!][0]! + [...use[1]!][0]!).toUpperCase();
}

/** Number of badge colours (see --team-0… in index.css). */
export const TEAM_COLORS = 8;
/** Colour of a team: always the same for a given identifier. */
export function teamColor(slug: string): number {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h % TEAM_COLORS;
}

/** Organisation and team to show: the last choice if it still exists, otherwise the first whole organisation. */
export function resolveSelection(teams: Team[], want: { org: string | null; sub: string | null }): { team: Team; sub: SubTeam | null } | null {
  const team = teams.find((t) => t.login.toLowerCase() === want.org?.toLowerCase()) ?? teams[0];
  if (!team) return null;
  const same = want.org?.toLowerCase() === team.login.toLowerCase();
  return { team, sub: (same && want.sub && team.subteams?.find((s) => s.slug === want.sub)) || null };
}
