// Preview magnifier: holding the mouse button enlarges the place under the cursor. A simple click still goes to the code.
export const LOUPE_HOLD_MS = 260;
export const LOUPE_SIZE = 300;
export const LOUPE_FACTOR = 2.4;
/** Beyond this, the mouse moved before the magnifier opened: it is not a press. */
export const LOUPE_SLIP = 6;

export interface LoupeView { x: number; y: number; url: string; /** size and place of the enlarged page in the magnifier */ w: number; h: number; left: number; top: number }

/** `page`: rectangle of the page on screen; (x, y): mouse. The point under the mouse is at the centre of the magnifier. */
export function loupeView(page: { left: number; top: number; width: number; height: number }, x: number, y: number, url: string): LoupeView {
  const k = LOUPE_FACTOR, c = LOUPE_SIZE / 2;
  return { x, y, url, w: page.width * k, h: page.height * k, left: c - (x - page.left) * k, top: c - (y - page.top) * k };
}
