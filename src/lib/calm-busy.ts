import { useEffect, useState } from "react";

/**
 * « Compilation… » affiché seulement si la compilation dure plus de `delay` ms.
 * En écrivant, chaque frappe relance une compilation de quelques dizaines de ms : sans ce délai,
 * le texte clignotait sans arrêt entre « Compilation… » et « ✓ 40 ms » (demandé par l'utilisateur, 21.12.2026).
 */
export class CalmBusy {
  private timer: ReturnType<typeof setTimeout> | null = null;
  shown = false;
  constructor(private onChange: (shown: boolean) => void, private delay = 600) {}

  set(busy: boolean) {
    if (busy) {
      if (this.shown || this.timer) return;
      this.timer = setTimeout(() => { this.timer = null; this.show(true); }, this.delay);
    } else {
      this.stop();
      this.show(false);
    }
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private show(v: boolean) {
    if (this.shown === v) return;
    this.shown = v;
    this.onChange(v);
  }
}

/** Vrai seulement quand `busy` dure depuis plus de `delay` ms. */
export function useCalmBusy(busy: boolean, delay = 600): boolean {
  const [shown, setShown] = useState(false);
  const [calm] = useState(() => new CalmBusy(setShown, delay));
  useEffect(() => { calm.set(busy); }, [busy, calm]);
  useEffect(() => () => calm.stop(), [calm]);
  return shown;
}
