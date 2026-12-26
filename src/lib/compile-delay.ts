// How long to wait after a typed letter: almost nothing when the document compiles fast, a little more when it is
// slow (otherwise the computer would spend its time on compilations outdated at once).
const MIN_MS = 50, MAX_MS = 400;

/** `last`: duration of the last compilation, in milliseconds. */
export const compileDelay = (last: number | undefined): number => Math.min(MAX_MS, Math.max(MIN_MS, Math.round(last ?? 0)));

/** An error is only shown after this time without typing: a half-written formula is always "wrong". */
export const ERROR_QUIET_MS = 350;
