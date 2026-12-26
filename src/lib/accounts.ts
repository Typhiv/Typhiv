/** GitHub account remembered by project: { project folder → GitHub login }, stored in the preferences. */
export type ProjectAccounts = Record<string, string>;

export function projectAccounts(prefs: Record<string, unknown>): ProjectAccounts {
  const v = prefs["projectAccounts"];
  return v && typeof v === "object" && !Array.isArray(v) ? (v as ProjectAccounts) : {};
}

const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function accountOfProject(prefs: Record<string, unknown>, root: string): string | undefined {
  const m = projectAccounts(prefs);
  const k = Object.keys(m).find((x) => norm(x) === norm(root));
  return k ? m[k] : undefined;
}

/** New table after associating (or dissociating, if login is null) a project with an account. */
export function withProjectAccount(prefs: Record<string, unknown>, root: string, login: string | null): ProjectAccounts {
  const m = { ...projectAccounts(prefs) };
  for (const k of Object.keys(m)) if (norm(k) === norm(root)) delete m[k];
  if (login) m[root] = login;
  return m;
}

/** When opening a project: the account to switch to, or null if there is nothing to do. */
export function accountToSwitchTo(prefs: Record<string, unknown>, root: string, active: string | null, known: string[]): string | null {
  const wanted = accountOfProject(prefs, root);
  if (!wanted || (active && same(active, wanted))) return null;
  return known.find((k) => same(k, wanted)) ?? null; // account deleted since: nothing is changed
}

/** "Stay signed in to GitHub" setting: maximum duration in days, 0 = no limit (applied in src-tauri, see accounts.rs). */
export const GITHUB_DAYS_PREF = "githubMaxDays";
const DAYS = [1, 7, 30, 91, 183, 0];
export const connectionDays = (prefs: Record<string, unknown>): number => {
  const v = prefs[GITHUB_DAYS_PREF];
  return typeof v === "number" && DAYS.includes(v) ? v : 183;
};
