// Pages du PDF → diapositives : les étapes d'une même diapositive (apparition pas à pas, `group` donné par le moteur)
// ne comptent que pour une. Règles sans effet de bord, testées seules.

export interface Slide { first: number; last: number }

/** Diapositives du document : pages qui se suivent avec le même `group` = une seule diapositive. */
export function slidesOf(pages: { group?: number | null }[]): Slide[] {
  const out: Slide[] = [];
  pages.forEach((p, i) => {
    const prev = out[out.length - 1];
    const g = p.group ?? null;
    if (prev && g !== null && pages[prev.last]?.group === g && prev.last === i - 1) prev.last = i;
    else out.push({ first: i, last: i });
  });
  return out;
}

/** Diapositive qui contient la page `i` (index dans `slides`). */
export function slideAt(slides: Slide[], i: number): number {
  const k = slides.findIndex((s) => i >= s.first && i <= s.last);
  return k < 0 ? Math.max(0, slides.length - 1) : k;
}

/** « Diapositive 3 / 12 », et l'étape si la diapositive en a plusieurs. */
export function position(slides: Slide[], i: number): { slide: number; slides: number; step: number; steps: number } {
  const k = slideAt(slides, i);
  const s = slides[k] ?? { first: 0, last: 0 };
  return { slide: k + 1, slides: slides.length, step: Math.min(Math.max(i - s.first + 1, 1), s.last - s.first + 1), steps: s.last - s.first + 1 };
}

/** Texte « 3 / 12 » ou « 3 / 12 · 2/3 » (étape). */
export function positionLabel(slides: Slide[], i: number): string {
  const p = position(slides, i);
  return p.steps > 1 ? `${p.slide} / ${p.slides} · ${p.step}/${p.steps}` : `${p.slide} / ${p.slides}`;
}

/** Page de la diapositive suivante (sa première étape), ou précédente (sa dernière étape) ; `null` : il n'y en a pas. */
export function slideJump(slides: Slide[], i: number, dir: 1 | -1): number | null {
  const k = slideAt(slides, i) + dir;
  const s = slides[k];
  return s ? (dir > 0 ? s.first : s.last) : null;
}

/** Notes à montrer pour la page `i` (celles de la page, sinon celles d'une autre étape de la même diapositive). */
export function notesAt(pages: { notes?: string | null }[], slides: Slide[], i: number): string {
  if (pages[i]?.notes) return pages[i]!.notes!;
  const s = slides[slideAt(slides, i)];
  if (!s) return "";
  for (let k = s.first; k <= s.last; k++) if (pages[k]?.notes) return pages[k]!.notes!;
  return "";
}

/** Actions des touches pendant la présentation (les deux fenêtres). */
export type PresentKey = "next" | "prev" | "first" | "last" | "black" | "white" | "laser" | "grid" | "pen" | "quit";
export function presentKey(key: string): PresentKey | null {
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) return "next";
  if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) return "prev";
  if (key === "Home") return "first";
  if (key === "End") return "last";
  if (key === "b" || key === "B" || key === ".") return "black"; // « . » : touche « écran noir » des télécommandes
  if (key === "w" || key === "W" || key === ",") return "white";
  if (key === "l" || key === "L") return "laser";
  if (key === "g" || key === "G") return "grid";
  if (key === "d" || key === "D") return "pen";
  if (key === "Escape") return "quit";
  return null;
}
