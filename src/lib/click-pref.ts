/** Clic dans l'aperçu : faut-il aller droit à la fonction qui dessine ? Réglage « clickToText » (coché par défaut) ; Alt fait l'inverse. */
export const directClick = (alt: boolean, prefs: Record<string, unknown>) => alt === (prefs["clickToText"] !== false);
