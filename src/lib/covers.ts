// Home page covers: colours, order and search. No side effects, tested alone.
import { currentLang, t } from "../i18n";
import { isPinned, pathKey, pinnedLabels } from "./pinned";

/** Background, text (placed on that background) and name of each colour. */
export const COVER_COLORS = [
  { name: "Vert", bg: "#9FE1CB", fg: "#085041" },
  { name: "Bleu", bg: "#B5D4F4", fg: "#0C447C" },
  { name: "Violet", bg: "#CECBF6", fg: "#3C3489" },
  { name: "Rose", bg: "#F4C0D1", fg: "#72243E" },
  { name: "Jaune", bg: "#FAC775", fg: "#633806" },
  { name: "Orange", bg: "#F5C4B3", fg: "#712B13" },
] as const;

/** Colours offered in one click; the others (including the sixth above, kept for projects that already have it): "Other". */
export const PICKED = 5;

/** Number of an offered colour, or free colour "#rrggbb". */
export type CoverColor = number | string;

/** Setting: project folder → colour. */
export const COLORS_PREF = "coverColors";
/** Setting: "list" = projects as a list rather than covers. */
export const VIEW_PREF = "homeView";
/** Projects shown before "Show all". */
export const SHOWN = 12;

const table = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const valid = (n: unknown): n is CoverColor => (typeof n === "number" ? Number.isInteger(n) && n >= 0 && n < COVER_COLORS.length : typeof n === "string" && /^#[0-9a-f]{6}$/i.test(n));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (c: number[]) => c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i]!, 0);
/** Contrast between two colours (at least 4.5 to read without effort). */
export const contrast = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Background and text of a cover. Free colour: the text is a dark or light shade of it, otherwise black or white, always readable. */
export function paint(color: CoverColor): { bg: string; fg: string } {
  if (typeof color === "number" || !valid(color)) return COVER_COLORS[color as number] ?? COVER_COLORS[0];
  const bg = rgb(color), to = (end: number, k: number) => bg.map((x) => Math.round(x + (end - x) * k));
  const black = [0, 0, 0], white = [255, 255, 255];
  const fg = [to(0, 0.72), to(255, 0.88)].find((c) => contrast(bg, c) >= 4.5) ?? (contrast(bg, black) > contrast(bg, white) ? black : white);
  return { bg: color, fg: "#" + fg.map((x) => x.toString(16).padStart(2, "0")).join("") };
}

/** Colour chosen for this project; otherwise a colour derived from its name, always the same. */
export function colorOf(prefs: Record<string, unknown>, root: string): CoverColor {
  const key = pathKey(root);
  for (const [k, v] of Object.entries(table(prefs[COLORS_PREF]))) if (pathKey(k) === key && valid(v)) return v;
  let h = 0;
  for (const c of nameOf(root).toLowerCase()) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h % COVER_COLORS.length;
}

export function withColor(prefs: Record<string, unknown>, root: string, color: CoverColor): Record<string, CoverColor> {
  const key = pathKey(root);
  const kept = Object.entries(table(prefs[COLORS_PREF])).filter(([k, v]) => pathKey(k) !== key && valid(v)) as [string, CoverColor][];
  return { ...Object.fromEntries(kept), [root]: color };
}

export const nameOf = (root: string) => root.split(/[\\/]/).filter(Boolean).pop() ?? root;

export interface HomeProject { root: string; label: string; pinned: boolean }

/** Home page projects: the pinned ones in their order, then the recent ones; each once. Two projects of the same name: "parent/name". */
export function homeProjects(recent: string[], pinned: string[]): HomeProject[] {
  const roots = [...pinned, ...recent.filter((r) => !isPinned(pinned, r))];
  const labels = pinnedLabels(roots);
  return roots.map((root, i) => ({ root, label: labels[i]!, pinned: i < pinned.length }));
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Search ignoring accents and capitals, in the name and location; all the words must be there. */
export function searchProjects(list: HomeProject[], q: string): HomeProject[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return words.length ? list.filter((p) => { const s = plain(`${p.label} ${p.root}`); return words.every((w) => s.includes(w)); }) : list;
}

/** "today", "yesterday", "5 days ago", then the date. `seconds`: since 1970; 0 = unknown. */
export function whenLabel(seconds: number, now = new Date()): string {
  if (!seconds) return "";
  const d = new Date(seconds * 1000);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000;
  const days = day(now) - day(d);
  if (days <= 0) return t("aujourd'hui");
  if (days < 7) return new Intl.RelativeTimeFormat(currentLang(), { numeric: "auto" }).format(-days, "day");
  return d.toLocaleDateString(currentLang(), { day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
