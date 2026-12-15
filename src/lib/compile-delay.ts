// Combien de temps attendre après une lettre tapée : presque rien quand le document se compile vite, un peu plus quand il est
// long (sinon l'ordinateur passerait son temps sur des compilations aussitôt périmées).
const MIN_MS = 50, MAX_MS = 400;

/** `last` : durée de la dernière compilation, en millisecondes. */
export const compileDelay = (last: number | undefined): number => Math.min(MAX_MS, Math.max(MIN_MS, Math.round(last ?? 0)));

/** Une erreur n'est montrée qu'après ce temps sans rien taper : une formule à moitié écrite est toujours « fausse ». */
export const ERROR_QUIET_MS = 350;
