/**
 * Queue by key: tasks sharing a key run one after the other, in call order.
 * Used for saves of one file: two close writes (automatic save then Ctrl+S)
 * can no longer cross on disk, the most recent always arrives last.
 */
export function makeSerial() {
  const tails = new Map<string, Promise<unknown>>();
  return function serial<T>(key: string, task: () => Promise<T>): Promise<T> {
    const prev = tails.get(key) ?? Promise.resolve();
    // The next task waits for the previous one, whether it succeeded or failed.
    const run = prev.then(task, task);
    const tail = run.catch(() => undefined);
    tails.set(key, tail);
    void tail.then(() => { if (tails.get(key) === tail) tails.delete(key); });
    return run;
  };
}
