// « Quoi de neuf » : après une mise à jour, une petite fenêtre résume les nouveautés en quelques phrases simples.
// À CHAQUE PUBLICATION : ajouter en tête de NEWS une entrée avec le numéro de l'étiquette (vX.Y.Z → "X.Y.Z"),
// et la traduction de chaque phrase dans src/i18n/en.ts et de.ts (un test le vérifie).

export interface News { version: string; items: string[] }

/** Du plus récent au plus ancien. */
export const NEWS: News[] = [
  { version: "0.3.7", items: [
    "Nouvelle fenêtre « Git travaille… » : quand un téléchargement, un envoi ou une publication dure, vous voyez ce qui se passe et depuis combien de temps.",
    "La même fenêtre d'attente s'affiche pendant l'export d'un gros document et le téléchargement d'un modèle officiel.",
    "Les fichiers supprimés vont maintenant dans la corbeille de l'ordinateur : vous pouvez les récupérer en cas d'erreur.",
    "Le bouton Accueil referme aussi les panneaux (Snippets…) pour revenir à une page de départ dégagée.",
    "Assistant IA : la question que vous êtes en train d'écrire est gardée quand vous passez à un autre panneau (Snippets…) ou fermez Typhive.",
    "Sous-équipes : un simple membre peut maintenant ajouter le premier rappel, modèle ou discussion.",
    "Cette fenêtre « Quoi de neuf » présente les nouveautés après chaque mise à jour (aussi dans la palette de commandes, Ctrl+K).",
  ] },
];

/** Préférence qui retient la dernière version dont on a montré les nouveautés. */
export const SEEN_PREF = "newsSeen";

/** Compare deux numéros « 1.2.3 » (les parties absentes valent 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0), pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/**
 * Nouveautés à montrer au démarrage de la version `current`.
 * - `seen` : dernière version déjà présentée (null : jamais) ;
 * - `existing` : Typhive était déjà utilisé avant (projets récents, réglages…). Une toute première installation ne montre rien ;
 *   un ancien utilisateur qui reçoit cette fenêtre pour la première fois voit seulement les nouveautés de cette version.
 */
export function newsToShow(seen: string | null, current: string, existing: boolean, news: News[] = NEWS): News[] {
  if (seen === null) return existing ? news.filter((n) => compareVersions(n.version, current) === 0) : [];
  return news.filter((n) => compareVersions(n.version, seen) > 0 && compareVersions(n.version, current) <= 0);
}
