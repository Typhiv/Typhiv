/** Click in the preview: should we go straight to the function that draws? "clickToText" setting (on by default); Alt does the opposite. */
export const directClick = (alt: boolean, prefs: Record<string, unknown>) => alt === (prefs["clickToText"] !== false);

/** Presentation: does the wheel change page? "wheelPages" setting (on by default). Ctrl + wheel always zooms. */
export const wheelTurns = (prefs: Record<string, unknown>) => prefs["wheelPages"] !== false;
