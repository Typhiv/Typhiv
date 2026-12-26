// Files that have no place in versions: caches left by other editors (e.g. `.typwriter/cache/`,
// 490 preview images seen on the user's computer). Rules without side effects, tested alone.

/** Beyond this, the list of modified files is folded at first: the "Save" button stays visible. */
export const FOLD_FROM = 15;

/** Cache folder containing `path` (".typwriter/cache/"), or null. A folder named cache, .cache or __pycache__. */
export function cacheDir(path: string): string | null {
  const parts = path.replace(/\\/g, "/").split("/");
  for (let i = 0; i < parts.length - 1; i++) {
    if (/^(?:\.?cache|__pycache__)$/i.test(parts[i]!)) return parts.slice(0, i + 1).join("/") + "/";
  }
  return null;
}

/** Cache folders among NEW files (not tracked yet), with their number of files, from the largest to the smallest. */
export function cacheGroups(newPaths: string[]): { dir: string; count: number }[] {
  const m = new Map<string, number>();
  for (const p of newPaths) {
    const d = cacheDir(p);
    if (d) m.set(d, (m.get(d) ?? 0) + 1);
  }
  return [...m].map(([dir, count]) => ({ dir, count })).sort((a, b) => b.count - a.count || a.dir.localeCompare(b.dir));
}

/** `.gitignore` with these folders added at the end (once each), without touching the rest. */
export function withIgnored(gitignore: string, dirs: string[]): string {
  const have = new Set(gitignore.split(/\r?\n/).map((l) => l.trim().replace(/^\//, "")));
  const add = dirs.filter((d) => !have.has(d) && !have.has(d.replace(/\/$/, "")));
  if (!add.length) return gitignore;
  const nl = gitignore.includes("\r\n") ? "\r\n" : "\n";
  const sep = gitignore && !gitignore.endsWith("\n") ? nl : "";
  return gitignore + sep + add.join(nl) + nl;
}
