import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalmBusy } from "./calm-busy";

describe("« Compilation… » sans clignoter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("une compilation courte n'affiche jamais « Compilation… »", () => {
    const seen: boolean[] = [];
    const c = new CalmBusy((v) => seen.push(v), 600);
    for (let i = 0; i < 20; i++) { // twenty keystrokes, each compiled in 50 ms
      c.set(true);
      vi.advanceTimersByTime(50);
      c.set(false);
      vi.advanceTimersByTime(100);
    }
    expect(seen).toEqual([]);
    expect(c.shown).toBe(false);
  });

  it("une compilation longue l'affiche, puis l'enlève à la fin", () => {
    const seen: boolean[] = [];
    const c = new CalmBusy((v) => seen.push(v), 600);
    c.set(true);
    vi.advanceTimersByTime(599);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([true]);
    c.set(true); // still in progress: nothing changes
    vi.advanceTimersByTime(2000);
    expect(seen).toEqual([true]);
    c.set(false);
    expect(seen).toEqual([true, false]);
  });

  it("arrêté (fenêtre fermée) : plus rien ne se déclenche", () => {
    const seen: boolean[] = [];
    const c = new CalmBusy((v) => seen.push(v), 600);
    c.set(true);
    c.stop();
    vi.advanceTimersByTime(5000);
    expect(seen).toEqual([]);
  });
});
