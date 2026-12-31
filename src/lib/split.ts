// Width shared between the code and the preview.
export const PREVIEW_DEFAULT = 42;
export const PREVIEW_MIN = 15;
export const PREVIEW_MAX = 80;

/** Width of the preview (in % of the area): safeguards so that neither the code nor the preview disappears. */
export function clampPreviewPct(v: unknown): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : PREVIEW_DEFAULT;
  return Math.min(PREVIEW_MAX, Math.max(PREVIEW_MIN, Math.round(n * 10) / 10));
}

/** Share of the preview (in %) when the handle is at `x`, in an area going from `left` to `left + width`. */
export function pctFromPointer(x: number, left: number, width: number): number {
  if (width <= 0) return PREVIEW_DEFAULT;
  return clampPreviewPct(((left + width - x) / width) * 100);
}
