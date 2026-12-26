// Pages prepared in advance for the presentation mode. A started preparation always goes to the end: turning pages
// fast no longer throws it away only to redo it afterwards.
export class PageLoader<T> {
  private ready = new Map<string, T>();
  private failed = new Set<string>();
  private running = new Set<string>();
  private wanted: string[] = [];
  private closed = false;
  constructor(private load: (key: string) => Promise<T | null>, private free: (v: T) => void, private onReady: () => void, private parallel = 2) {}

  get(key: string): T | undefined { return this.ready.get(key); }

  /** Pages useful now, the most urgent first. The others are released. */
  want(keys: string[]) {
    this.wanted = [...new Set(keys)];
    this.failed.clear(); // a failed page is tried again when we return to it
    for (const [k, v] of this.ready) if (!this.wanted.includes(k)) { this.ready.delete(k); this.free(v); }
    this.next();
  }

  close() {
    this.closed = true;
    this.wanted = [];
    for (const v of this.ready.values()) this.free(v);
    this.ready.clear();
  }

  private next() {
    for (const k of this.wanted) {
      if (this.running.size >= this.parallel) return;
      if (this.ready.has(k) || this.running.has(k) || this.failed.has(k)) continue;
      this.running.add(k);
      void this.load(k).catch(() => null).then((v) => {
        this.running.delete(k);
        if (v === null) this.failed.add(k);
        else if (this.closed || !this.wanted.includes(k)) this.free(v); // we are already far away: do not keep it in memory
        else { this.ready.set(k, v); this.onReady(); }
        if (!this.closed) this.next();
      });
    }
  }
}

/** Pages to prepare around page `i`: this one, the next, the previous, then the two after. */
export const around = (i: number, n: number) => [i, i + 1, i - 1, i + 2, i + 3].filter((k) => k >= 0 && k < n);

/** Largest size of the page (proportions kept) that fits on the screen. */
export function fit(w: number, h: number, boxW: number, boxH: number) {
  const k = Math.min(boxW / Math.max(w, 1), boxH / Math.max(h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
