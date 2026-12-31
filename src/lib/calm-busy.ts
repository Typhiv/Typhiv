// Shows « Compilation… » only when it lasts, so that the text does not flicker.
import { useEffect, useState } from "react";

/**
 * "Compiling…" displayed only if the compilation lasts more than `delay` ms.
 * While writing, each keystroke starts a compilation of a few tens of ms: without this delay,
 * the text kept flickering between "Compiling…" and "✓ 40 ms" (requested by the user, 21 Dec 2026).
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

/** True only when `busy` has lasted more than `delay` ms. */
export function useCalmBusy(busy: boolean, delay = 600): boolean {
  const [shown, setShown] = useState(false);
  const [calm] = useState(() => new CalmBusy(setShown, delay));
  useEffect(() => { calm.set(busy); }, [busy, calm]);
  useEffect(() => () => calm.stop(), [calm]);
  return shown;
}
