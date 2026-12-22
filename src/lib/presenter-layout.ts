// Écran du présentateur : place des zones (diapositive montrée, suivante, notes), gardée d'une fois sur l'autre,
// et glissement du doigt pour changer de diapositive. Règles sans effet de bord, testées seules.

/** `cur` : part de la largeur pour la diapositive montrée (le reste : la suivante) ; `top` : part de la hauteur pour les diapositives (le reste : les notes). */
export interface Split { cur: number; top: number }
export const DEFAULT_SPLIT: Split = { cur: 0.6, top: 0.68 };
const KEY = "typhiv-presentateur-zones";

const clamp = (x: number, a: number, b: number) => (Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : (a + b) / 2);
/** Jamais une zone réduite à rien : chacune garde au moins 15 % (les notes, 12 %). */
export const clampSplit = (s: Split): Split => ({ cur: clamp(s.cur, 0.15, 0.85), top: clamp(s.top, 0.2, 0.88) });

export function readSplit(): Split {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Split> | null;
    return v && typeof v.cur === "number" && typeof v.top === "number" ? clampSplit({ cur: v.cur, top: v.top }) : DEFAULT_SPLIT;
  } catch {
    return DEFAULT_SPLIT;
  }
}
export function saveSplit(s: Split) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible */ }
}

/**
 * Glissement du doigt : 1 = diapositive suivante (doigt vers la gauche), -1 = précédente, null = pas un glissement
 * (trop court, trop lent, ou surtout vertical : on fait défiler, on ne change pas de diapositive).
 */
export function swipeDir(dx: number, dy: number, ms: number): 1 | -1 | null {
  if (Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(dy) || ms > 800) return null;
  return dx < 0 ? 1 : -1;
}
