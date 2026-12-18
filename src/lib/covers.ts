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

/** Réglage : dossier du projet → numéro de couleur. */
export const COLORS_PREF = "coverColors";
/** Réglage : « list » = projets en liste plutôt qu'en couvertures. */
export const VIEW_PREF = "homeView";
/** Projets montrés avant « Tout afficher ». */
export const SHOWN = 12;

const table = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const valid = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < COVER_COLORS.length;

/** Couleur choisie pour ce projet ; sinon une couleur tirée de son nom, toujours la même. */
export function colorOf(prefs: Record<string, unknown>, root: string): number {
  const key = pathKey(root);
  for (const [k, v] of Object.entries(table(prefs[COLORS_PREF]))) if (pathKey(k) === key && valid(v)) return v;
  let h = 0;
  for (const c of nameOf(root).toLowerCase()) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return h % COVER_COLORS.length;
}

export function withColor(prefs: Record<string, unknown>, root: string, color: number): Record<string, number> {
  const key = pathKey(root);
  const kept = Object.entries(table(prefs[COLORS_PREF])).filter(([k, v]) => pathKey(k) !== key && valid(v)) as [string, number][];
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
