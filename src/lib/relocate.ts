// A project changed folder (renamed or moved): everything Typhiv remembers about it must follow. The settings
// contain paths in several places (recent, pinned, project account, spelling…): the path is replaced
// everywhere it appears, so that a future setting follows too without having to think of it. No side effects, tested
// alone.
import { pathKey } from "./pinned";
import { rootKey } from "./readonly";

/** The path `p` after moving `from` to `to`: the folder itself, or what it contains. Otherwise unchanged. */
export function movedPath(p: string, from: string, to: string): string {
  const [k, f] = [pathKey(p), pathKey(from)];
  if (k === f) return to;
  if (!k.startsWith(f + "/")) return p;
  const rest = p.trim().replace(/[\\/]+$/, "").slice(f.length);
  return to.replace(/[\\/]+$/, "") + (to.includes("\\") ? rest.replace(/\//g, "\\") : rest);
}

/** Replaces the path in a setting, whatever its form (text, list, table whose keys are folders). */
export function movedValue<T>(v: T, from: string, to: string): T {
  if (typeof v === "string") return movedPath(v, from, to) as T;
  if (Array.isArray(v)) return v.map((x) => movedValue(x, from, to)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [movedPath(k, from, to), movedValue(x, from, to)])) as T;
  return v;
}

/** What the computer remembers outside the settings: open tabs, read-only state, comments already announced. */
export function moveStorage(storage: Pick<Storage, "getItem" | "setItem">, from: string, to: string) {
  const edit = (key: string, f: (v: unknown) => unknown) => {
    try {
      const raw = storage.getItem(key);
      if (raw) storage.setItem(key, JSON.stringify(f(JSON.parse(raw))));
    } catch { /* unreadable or unavailable: only this memory is lost */ }
  };
  const keys = (v: unknown, f: (k: string) => string) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [f(k), x])) : v);
  edit("typhive-sessions", (v) => keys(v, (k) => movedPath(k, from, to)));
  edit("typhive-remarques-ia", (v) => keys(v, (k) => movedPath(k, from, to)));
  edit("typhive-readonly", (v) => keys(v, (k) => (k === rootKey(from) ? rootKey(to) : k)));
  const [a, b] = [pathKey(from) + "|", pathKey(to) + "|"];
  edit("typhive-seen-mentions", (v) => (Array.isArray(v) ? v.map((x) => (typeof x === "string" && x.startsWith(a) ? b + x.slice(a.length) : x)) : v));
}
