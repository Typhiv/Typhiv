// Limits of the width of the left panel.
export const SIDE_DEFAULT = 300;
/** Width of the left panel: neither too narrow, nor so wide as to hide the document. */
export function sideWidth(v: unknown, windowWidth: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : SIDE_DEFAULT;
  return Math.round(Math.max(240, Math.min(n, 800, Math.max(SIDE_DEFAULT, windowWidth * 0.5))));
}
