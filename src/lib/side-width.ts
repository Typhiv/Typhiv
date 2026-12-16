export const SIDE_DEFAULT = 300;
/** Largeur du panneau de gauche : ni trop étroite, ni au point de cacher le document. */
export function sideWidth(v: unknown, windowWidth: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : SIDE_DEFAULT;
  return Math.round(Math.max(240, Math.min(n, 800, Math.max(SIDE_DEFAULT, windowWidth * 0.5))));
}
