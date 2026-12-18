// Fichiers qui n'ont rien à faire dans les versions : caches laissés par d'autres éditeurs (ex. `.typwriter/cache/`,
// 490 images d'aperçu vues chez l'utilisateur). Règles sans effet de bord, testées seules.

/** Au-delà, la liste des fichiers modifiés est repliée au départ : le bouton « Enregistrer » reste visible. */
export const FOLD_FROM = 15;

/** Dossier de cache contenant `path` (« .typwriter/cache/ »), ou null. Un dossier nommé cache, .cache ou __pycache__. */
export function cacheDir(path: string): string | null {
  const parts = path.replace(/\\/g, "/").split("/");
  for (let i = 0; i < parts.length - 1; i++) {
    if (/^(?:\.?cache|__pycache__)$/i.test(parts[i]!)) return parts.slice(0, i + 1).join("/") + "/";
  }
  return null;
}

/** Dossiers de cache parmi les fichiers NOUVEAUX (pas encore suivis), avec leur nombre de fichiers, du plus gros au plus petit. */
export function cacheGroups(newPaths: string[]): { dir: string; count: number }[] {
  const m = new Map<string, number>();
  for (const p of newPaths) {
    const d = cacheDir(p);
    if (d) m.set(d, (m.get(d) ?? 0) + 1);
  }
  return [...m].map(([dir, count]) => ({ dir, count })).sort((a, b) => b.count - a.count || a.dir.localeCompare(b.dir));
}

/** `.gitignore` avec ces dossiers ajoutés à la fin (une fois chacun), sans toucher au reste. */
export function withIgnored(gitignore: string, dirs: string[]): string {
  const have = new Set(gitignore.split(/\r?\n/).map((l) => l.trim().replace(/^\//, "")));
  const add = dirs.filter((d) => !have.has(d) && !have.has(d.replace(/\/$/, "")));
  if (!add.length) return gitignore;
  const nl = gitignore.includes("\r\n") ? "\r\n" : "\n";
  const sep = gitignore && !gitignore.endsWith("\n") ? nl : "";
  return gitignore + sep + add.join(nl) + nl;
}
