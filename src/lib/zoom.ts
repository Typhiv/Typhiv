// Zoom and movement of a page in the presentation.
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 6;

export const clampZoom = (z: number) => (Number.isFinite(z) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) : ZOOM_MIN);

export interface Pan { x: number; y: number }

/** Keeps the page in the window: at zoom 1 (whole page) it is centred, otherwise it cannot be taken out of view. */
export function clampPan(p: Pan, zoom: number, w: number, h: number): Pan {
  const mx = Math.max(0, ((zoom - 1) * w) / 2);
  const my = Math.max(0, ((zoom - 1) * h) / 2);
  const fix = (v: number) => (v === 0 ? 0 : v); // avoids -0
  return { x: fix(Math.min(mx, Math.max(-mx, p.x))), y: fix(Math.min(my, Math.max(-my, p.y))) };
}

/** New zoom around a point (cx, cy) of the window, so that this point stays under the cursor. */
export function zoomAt(zoom: number, pan: Pan, next: number, cx: number, cy: number, w: number, h: number): { zoom: number; pan: Pan } {
  const z = clampZoom(next);
  const k = z / zoom;
  const dx = cx - w / 2, dy = cy - h / 2;
  return { zoom: z, pan: clampPan({ x: dx - (dx - pan.x) * k, y: dy - (dy - pan.y) * k }, z, w, h) };
}

// ───────── two-finger zoom (touchpad) and Ctrl + wheel ─────────
// On Windows (WebView2), spreading or pinching two fingers arrives as a wheel with Ctrl pressed:
// small deltaY for the touchpad, about ±100 per wheel notch. The difference is bounded so that a notch does not jump too
// far.

/** Multiplying factor for a wheel event with Ctrl (deltaY < 0: enlarge). */
export function pinchFactor(deltaY: number): number {
  if (!Number.isFinite(deltaY)) return 1;
  const d = Math.max(-40, Math.min(40, deltaY));
  return Math.exp(-d * 0.005);
}

export const PREVIEW_ZOOM_MIN = 40;
export const PREVIEW_ZOOM_MAX = 250;
/** New zoom of the preview (in %), kept between 40 and 250 %. */
export const nextPreviewZoom = (zoom: number, deltaY: number) =>
  Math.min(PREVIEW_ZOOM_MAX, Math.max(PREVIEW_ZOOM_MIN, zoom * pinchFactor(deltaY)));

/** Scrolling to apply after a zoom of ratio k to keep the same point under the fingers (position c in the window). */
export const keepUnder = (scroll: number, c: number, k: number) => Math.max(0, (scroll + c) * k - c);

export const CODE_SIZE = 13;
export const CODE_SIZE_MIN = 9;
export const CODE_SIZE_MAX = 32;
/** Reading size of the code (pixels) after a gesture, kept between 9 and 32. */
export const nextCodeSize = (size: number, deltaY: number) =>
  Math.min(CODE_SIZE_MAX, Math.max(CODE_SIZE_MIN, size * pinchFactor(deltaY)));
/** Size saved in the settings (invalid value: normal size). */
export const codeSizeOf = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(CODE_SIZE_MAX, Math.max(CODE_SIZE_MIN, v)) : CODE_SIZE;

/** Preview zoom multiplied by `f` (gesture), kept between 40 and 250 %. */
export const scalePreviewZoom = (zoom: number, f: number) =>
  Math.min(PREVIEW_ZOOM_MAX, Math.max(PREVIEW_ZOOM_MIN, zoom * (Number.isFinite(f) && f > 0 ? f : 1)));
/** Code size multiplied by `f` (gesture), kept between 9 and 32 px. */
export const scaleCodeSize = (size: number, f: number) =>
  Math.min(CODE_SIZE_MAX, Math.max(CODE_SIZE_MIN, size * (Number.isFinite(f) && f > 0 ? f : 1)));

/**
 * Zoom keyboard shortcut: Ctrl + "+" (or "="), Ctrl + "-", Ctrl + 0 (also numeric keypad and AZERTY keyboard,
 * where the 0 of the top row gives "à"). Returns null for any other key.
 */
export function zoomKey(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): "in" | "out" | "reset" | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") return "in";
  if (e.key === "-" || e.code === "NumpadSubtract") return "out";
  if (e.key === "0" || e.code === "Digit0" || e.code === "Numpad0") return "reset";
  return null;
}
