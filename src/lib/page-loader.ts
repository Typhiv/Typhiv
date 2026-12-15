// Pages préparées à l'avance pour le mode présentation. Une préparation commencée va toujours au bout : tourner les pages
// vite ne la jette plus pour la refaire ensuite.
export class PageLoader<T> {
  private ready = new Map<string, T>();
  private failed = new Set<string>();
  private running = new Set<string>();
  private wanted: string[] = [];
  private closed = false;
  constructor(private load: (key: string) => Promise<T | null>, private free: (v: T) => void, private onReady: () => void, private parallel = 2) {}

  get(key: string): T | undefined { return this.ready.get(key); }

  /** Pages utiles maintenant, la plus urgente d'abord. Les autres sont libérées. */
  want(keys: string[]) {
    this.wanted = [...new Set(keys)];
    this.failed.clear(); // une page ratée est retentée quand on y revient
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
        else if (this.closed || !this.wanted.includes(k)) this.free(v); // on est déjà loin : ne pas garder en mémoire
        else { this.ready.set(k, v); this.onReady(); }
        if (!this.closed) this.next();
      });
    }
  }
}

/** Pages à préparer autour de la page `i` : celle-ci, la suivante, la précédente, puis les deux d'après. */
export const around = (i: number, n: number) => [i, i + 1, i - 1, i + 2, i + 3].filter((k) => k >= 0 && k < n);

/** Plus grande taille de la page (proportions gardées) qui tient dans l'écran. */
export function fit(w: number, h: number, boxW: number, boxH: number) {
  const k = Math.min(boxW / Math.max(w, 1), boxH / Math.max(h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
