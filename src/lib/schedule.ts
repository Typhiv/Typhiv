// Periodic tasks (backups, automatic synchronisation): "is it time?".
//
// We do NOT look at whether the clock falls exactly on a multiple of N minutes: the web engine delays the timers of a
// background window or when the computer wakes up, and a check at 9 min 59 s then at 11 min 00 s skipped
// minute 10 (hence the backup). We rather compare with the last successful run: a late task starts at the next tick.

/** Must the task whose last run dates from `last` (ms) start again at `now`, with an interval of `everyMs`? */
export function isDue(last: number, now: number, everyMs: number): boolean {
  if (!(everyMs > 0)) return false;
  // Computer clock moved back (manual time change, synchronisation): we start again from now.
  if (now < last) return true;
  return now - last >= everyMs;
}

/**
 * Memory of the last runs, by project. `start` is the starting point: the first run happens a full
 * interval after the application opens (as before), not at once.
 */
export function makeSchedule(start: number) {
  const last = new Map<string, number>();
  return {
    /** True if the task of `key` must start now. */
    due: (key: string, now: number, everyMs: number) => isDue(last.get(key) ?? start, now, everyMs),
    /** To be called when the task of `key` has been done. */
    done: (key: string, now: number) => void last.set(key, now),
  };
}
