// Files and folders where spelling (and grammar) are not checked, by project.
// Personal setting, stored in the preferences: `spellOff` = { project folder: [paths] }.
// A path ending with "/" designates a folder (and everything it contains).

export type SpellOff = Record<string, string[]>;

export const spellOffList = (prefs: Record<string, unknown>, root: string): string[] => {
  const all = prefs["spellOff"];
  const list = all && typeof all === "object" ? (all as SpellOff)[root] : undefined;
  return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
};

/** Is checking turned off for this file (itself or one of its folders)? */
export function isSpellOff(list: string[], path: string): boolean {
  return list.some((e) => (e.endsWith("/") ? path.startsWith(e) : e === path));
}

/** Turned-off folder containing this file (to explain it to the user), or `null`. */
export function offFolderOf(list: string[], path: string): string | null {
  return list.filter((e) => e.endsWith("/") && path.startsWith(e)).sort((a, b) => a.length - b.length)[0] ?? null;
}

/** Adds or removes a file (`dir = false`) or a folder (`dir = true`) from the list. */
export function toggleSpellOff(list: string[], path: string, dir: boolean): string[] {
  const key = dir ? path.replace(/\/+$/, "") + "/" : path;
  return list.includes(key) ? list.filter((e) => e !== key) : [...list, key].sort();
}

/** After a renaming or a move, the list follows the file or folder. */
export function renameInSpellOff(list: string[], from: string, to: string): string[] {
  return list.map((e) => (e === from ? to : e === from + "/" ? to + "/" : e.startsWith(from + "/") ? to + "/" + e.slice(from.length + 1) : e));
}
