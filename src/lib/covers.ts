// Couvertures de l'accueil : couleurs, ordre et recherche. Sans effet de bord, testé seul.
import { currentLang, t } from "../i18n";
import { isPinned, pathKey, pinnedLabels } from "./pinned";

/** Fond, texte (posé sur ce fond) et nom de chaque couleur. */
export const COVER_COLORS = [
  { name: "Vert", bg: "#9FE1CB", fg: "#085041" },
  { name: "Bleu", bg: "#B5D4F4", fg: "#0C447C" },
  { name: "Violet", bg: "#CECBF6", fg: "#3C3489" },
  { name: "Rose", bg: "#F4C0D1", fg: "#72243E" },
  { name: "Jaune", bg: "#FAC775", fg: "#633806" },
  { name: "Orange", bg: "#F5C4B3", fg: "#712B13" },
] as const;

/** Couleurs proposées d'un clic ; les autres (dont la sixième ci-dessus, gardée pour les projets qui l'ont déjà) : « Autre ». */
export const PICKED = 5;

/** Numéro d'une couleur proposée, ou couleur libre « #rrggbb ». */
export type CoverColor = number | string;

/** Réglage : dossier du projet → couleur. */
export const COLORS_PREF = "coverColors";
/** Réglage : « list » = projets en liste plutôt qu'en couvertures. */
export const VIEW_PREF = "homeView";
/** Projets montrés avant « Tout afficher ». */
export const SHOWN = 12;

const table = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const valid = (n: unknown): n is CoverColor => (typeof n === "number" ? Number.isInteger(n) && n >= 0 && n < COVER_COLORS.length : typeof n === "string" && /^#[0-9a-f]{6}$/i.test(n));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (c: number[]) => c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i]!, 0);
/** Contraste entre deux couleurs (4,5 au moins pour lire sans effort). */
export const contrast = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Fond et texte d'une couverture. Couleur libre : le texte en est une teinte foncée ou claire, sinon noir ou blanc, toujours lisible. */
export function paint(color: CoverColor): { bg: string; fg: string } {
  if (typeof color === "number" || !valid(color)) return COVER_COLORS[color as number] ?? COVER_COLORS[0];
  const bg = rgb(color), to = (end: number, k: number) => bg.map((x) => Math.round(x + (end - x) * k));
  const black = [0, 0, 0], white = [255, 255, 255];
  const fg = [to(0, 0.72), to(255, 0.88)].find((c) => contrast(bg, c) >= 4.5) ?? (contrast(bg, black) > contrast(bg, white) ? black : white);
  return { bg: color, fg: "#" + fg.map((x) => x.toString(16).padStart(2, "0")).join("") };
}

/** Couleur choisie pour ce projet ; sinon une couleur tirée de son nom, toujours la même. */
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

/** Projets de l'accueil : les épinglés dans leur ordre, puis les récents ; chacun une fois. Deux projets du même nom : « parent/nom ». */
export function homeProjects(recent: string[], pinned: string[]): HomeProject[] {
  const roots = [...pinned, ...recent.filter((r) => !isPinned(pinned, r))];
  const labels = pinnedLabels(roots);
  return roots.map((root, i) => ({ root, label: labels[i]!, pinned: i < pinned.length }));
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Recherche sans accents ni majuscules, dans le nom et l'emplacement ; tous les mots doivent y être. */
export function searchProjects(list: HomeProject[], q: string): HomeProject[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return words.length ? list.filter((p) => { const s = plain(`${p.label} ${p.root}`); return words.every((w) => s.includes(w)); }) : list;
}

/** « aujourd'hui », « hier », « il y a 5 jours », puis la date. `seconds` : depuis 1970 ; 0 = inconnu. */
export function whenLabel(seconds: number, now = new Date()): string {
  if (!seconds) return "";
  const d = new Date(seconds * 1000);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000;
  const days = day(now) - day(d);
  if (days <= 0) return t("aujourd'hui");
  if (days < 7) return new Intl.RelativeTimeFormat(currentLang(), { numeric: "auto" }).format(-days, "day");
  return d.toLocaleDateString(currentLang(), { day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
