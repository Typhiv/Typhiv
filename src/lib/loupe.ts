// Loupe de l'aperçu : rester appuyé avec la souris agrandit l'endroit sous le curseur. Un clic simple va toujours au code.
export const LOUPE_HOLD_MS = 260;
export const LOUPE_SIZE = 300;
export const LOUPE_FACTOR = 2.4;
/** Au-delà, la souris a bougé avant que la loupe ne s'ouvre : ce n'est pas un appui. */
export const LOUPE_SLIP = 6;

export interface LoupeView { x: number; y: number; url: string; /** taille et place de la page agrandie dans la loupe */ w: number; h: number; left: number; top: number }

/** `page` : rectangle de la page à l'écran ; (x, y) : souris. Le point sous la souris est au centre de la loupe. */
export function loupeView(page: { left: number; top: number; width: number; height: number }, x: number, y: number, url: string): LoupeView {
  const k = LOUPE_FACTOR, c = LOUPE_SIZE / 2;
  return { x, y, url, w: page.width * k, h: page.height * k, left: c - (x - page.left) * k, top: c - (y - page.top) * k };
}
