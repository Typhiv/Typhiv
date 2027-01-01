// Pinned folders: a short list of folders to reopen in one click (at the top of the home page), kept in the settings.
// Rules without side effects, tested alone.

/** Name of the setting (in settings.prefs). */
export const PINNED_PREF = "pinnedFolders";
/** Beyond this, the menu would become unreadable: we politely refuse to pin more. */
export const MAX_PINNED = 30;
/** Setting: "list" = pinned folders as a list rather than covers. */
export const PINNED_VIEW_PREF = "pinnedView";

/** Windows path ("C:\…" or "\\server\…"): case does not matter there. */
const isWindowsPath = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\") || p.startsWith("//");

/** Comparable form of a path: "/" everywhere, no final "/", no case on Windows. */
export function pathKey(p: string): string {
  let s = p.trim().replace(/\\/g, "/");
  while (s.length > 1 && s.endsWith("/") && !/^[A-Za-z]:\/$/.test(s)) s = s.slice(0, -1);
  return isWindowsPath(p.trim()) ? s.toLowerCase() : s;
}

export const samePath = (a: string, b: string) => pathKey(a) === pathKey(b);

/** List read from the settings: only non-empty paths, without duplicates (damaged setting = empty list). */
export function pinnedFolders(prefs: Record<string, unknown>): string[] {
  const raw = prefs[PINNED_PREF];
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== "string" || !x.trim()) continue;
    if (!out.some((y) => samePath(x, y))) out.push(x);
  }
  return out.slice(0, MAX_PINNED);
}

export const isPinned = (list: string[], path: string) => list.some((x) => samePath(x, path));

/** Pins (at the end) or unpins a folder. Returns `null` if the list is full. */
export function togglePinned(list: string[], path: string): string[] | null {
  if (isPinned(list, path)) return list.filter((x) => !samePath(x, path));
  if (list.length >= MAX_PINNED) return null;
  return [...list, path];
}

/** Moves a folder one place up (-1) or down (+1). */
export function movePinned(list: string[], path: string, delta: -1 | 1): string[] {
  const i = list.findIndex((x) => samePath(x, path));
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

const parts = (p: string) => p.replace(/\\/g, "/").split("/").filter(Boolean);

/**
 * Displayed name of each folder: its name alone, or "parent/name" when two pinned folders have the same name
 * (two "memoire" in two different folders).
 */
export function pinnedLabels(list: string[]): string[] {
  const name = (p: string) => parts(p).pop() ?? p;
  return list.map((p) => {
    const n = name(p);
    const twins = list.filter((q) => q !== p && name(q).toLowerCase() === n.toLowerCase());
    if (!twins.length) return n;
    const ps = parts(p);
    return ps.length > 1 ? `${ps[ps.length - 2]}/${n}` : n;
  });
}

// ───────────── pinned files (in a project) ─────────────

/** Name of the setting for pinned files. */
export const PINNED_FILES_PREF = "pinnedFiles";
export const MAX_PINNED_FILES = 50;

/** A pinned file: the project's folder and the file's path in that project ("chapitres/intro.typ"). */
export interface PinnedFile { root: string; path: string }

const sameFile = (a: PinnedFile, root: string, path: string) => samePath(a.root, root) && a.path === path;

/** List read from the settings: only complete entries, without duplicates (damaged setting = empty list). */
export function pinnedFiles(prefs: Record<string, unknown>): PinnedFile[] {
  const raw = prefs[PINNED_FILES_PREF];
  if (!Array.isArray(raw)) return [];
  const out: PinnedFile[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const { root, path } = x as Record<string, unknown>;
    if (typeof root !== "string" || typeof path !== "string" || !root.trim() || !path.trim()) continue;
    if (!out.some((y) => sameFile(y, root, path))) out.push({ root, path });
  }
  return out.slice(0, MAX_PINNED_FILES);
}

export const isFilePinned = (list: PinnedFile[], root: string, path: string) => list.some((x) => sameFile(x, root, path));

/** Pins (at the end) or unpins a file. Returns `null` if the list is full. */
export function toggleFilePinned(list: PinnedFile[], root: string, path: string): PinnedFile[] | null {
  if (isFilePinned(list, root, path)) return list.filter((x) => !sameFile(x, root, path));
  if (list.length >= MAX_PINNED_FILES) return null;
  return [...list, { root, path }];
}

/** File (or folder) renamed or moved in a project: pinned files follow. Same list if nothing changes. */
export function renamePinnedFiles(list: PinnedFile[], root: string, from: string, to: string): PinnedFile[] {
  let changed = false;
  const out = list.map((x) => {
    if (!samePath(x.root, root)) return x;
    if (x.path === from) { changed = true; return { ...x, path: to }; }
    if (x.path.startsWith(from + "/")) { changed = true; return { ...x, path: to + x.path.slice(from.length) }; }
    return x;
  });
  return changed ? out : list;
}

/** File (or folder) deleted: its pinned files disappear from the list. Same list if nothing changes. */
export function forgetPinnedFiles(list: PinnedFile[], root: string, path: string): PinnedFile[] {
  const out = list.filter((x) => !(samePath(x.root, root) && (x.path === path || x.path.startsWith(path + "/"))));
  return out.length === list.length ? list : out;
}

/** Displayed name of a pinned file: its name, and the project it comes from. */
export function pinnedFileLabel(f: PinnedFile): { name: string; project: string } {
  return { name: f.path.split("/").pop() || f.path, project: parts(f.root).pop() ?? f.root };
}
