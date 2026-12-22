import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clampSplit, DEFAULT_SPLIT, readSplit, saveSplit, swipeDir } from "./presenter-layout";

// Stockage de la fenêtre : Node récent en a un ; sinon, un en mémoire.
beforeAll(() => {
  if (typeof globalThis.localStorage?.getItem === "function") return;
  const mem = new Map<string, string>();
  const fake = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true, writable: true });
});

describe("place des zones de l'écran du présentateur", () => {
  beforeEach(() => localStorage.clear());
  it("rien de gardé, ou gardé abîmé : place habituelle", () => {
    expect(readSplit()).toEqual(DEFAULT_SPLIT);
    localStorage.setItem("typhiv-presentateur-zones", "pas du json");
    expect(readSplit()).toEqual(DEFAULT_SPLIT);
    localStorage.setItem("typhiv-presentateur-zones", JSON.stringify({ cur: "a" }));
    expect(readSplit()).toEqual(DEFAULT_SPLIT);
  });
  it("gardée d'une fois sur l'autre", () => {
    saveSplit({ cur: 0.4, top: 0.5 });
    expect(readSplit()).toEqual({ cur: 0.4, top: 0.5 });
  });
  it("une zone n'est jamais réduite à rien, même tirée au bord", () => {
    expect(clampSplit({ cur: -3, top: 2 })).toEqual({ cur: 0.15, top: 0.88 });
    expect(clampSplit({ cur: 1, top: 0 })).toEqual({ cur: 0.85, top: 0.2 });
    expect(clampSplit({ cur: NaN, top: 0.5 }).cur).toBeCloseTo(0.5);
  });
});

describe("glisser le doigt pour changer de diapositive", () => {
  it("vers la gauche : suivante ; vers la droite : précédente", () => {
    expect(swipeDir(-120, 10, 200)).toBe(1);
    expect(swipeDir(120, -20, 300)).toBe(-1);
  });
  it("trop court, trop lent ou surtout vertical : rien", () => {
    expect(swipeDir(-30, 0, 100)).toBeNull();
    expect(swipeDir(-200, 0, 1500)).toBeNull();
    expect(swipeDir(-80, 100, 200)).toBeNull();
  });
});
