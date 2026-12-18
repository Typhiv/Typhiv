import { describe, expect, it } from "vitest";
import { clock, elapsed, keyStep, pageInfos, pause, windowParams, windowUrl, type Timer } from "./second-window";

describe("deuxième fenêtre", () => {
  it("l'adresse garde le dossier du projet tel quel (espaces, accents, barres)", () => {
    const root = "C:\\Users\\Zoé\\Mes projets\\Rapport & annexes";
    const url = windowUrl("presenter", root);
    expect(url.startsWith("index.html?")).toBe(true);
    expect(windowParams(url.slice("index.html".length))).toEqual({ kind: "presenter", root });
    expect(windowParams("?w=preview&root=%2Fhome%2Fa")).toEqual({ kind: "preview", root: "/home/a" });
  });
  it("la fenêtre principale n'a pas de paramètres ; un paramètre inconnu est ignoré", () => {
    expect(windowParams("")).toBeNull();
    expect(windowParams("?w=autre&root=C:/p")).toBeNull();
    expect(windowParams("?w=preview")).toBeNull();
  });
  it("seules les empreintes et tailles des pages sont annoncées (pas les images)", () => {
    expect(pageInfos([{ index: 0, hash: "ab", width: 595, height: 842, url: "blob:x", kind: "svg" } as never])).toEqual([{ index: 0, hash: "ab", width: 595, height: 842 }]);
  });
});

describe("écran du présentateur", () => {
  it("chronomètre lisible", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(65_400)).toBe("1:05");
    expect(clock(3_729_000)).toBe("1:02:09");
    expect(clock(-5)).toBe("0:00");
  });
  it("pause et reprise : le temps en pause n'est pas compté", () => {
    let t: Timer = { since: 1000, kept: 0 };
    expect(elapsed(t, 61_000)).toBe(60_000);
    t = pause(t, 61_000); // pause à 1 min
    expect(elapsed(t, 500_000)).toBe(60_000);
    t = pause(t, 500_000); // reprise
    expect(elapsed(t, 530_000)).toBe(90_000);
  });
  it("touches : suivante, précédente, début, fin, bornées", () => {
    expect(keyStep("ArrowRight", 2, 5)).toBe(3);
    expect(keyStep(" ", 4, 5)).toBe(4);
    expect(keyStep("PageUp", 0, 5)).toBe(0);
    expect(keyStep("End", 1, 5)).toBe(4);
    expect(keyStep("Home", 3, 5)).toBe(0);
    expect(keyStep("a", 3, 5)).toBeNull();
    expect(keyStep("ArrowRight", 0, 0)).toBe(0);
  });
});

describe("survol d'un appel de fonction", () => {
  it("le nom d'une fonction suivie de « ( » donne la place après la parenthèse ; sinon rien", async () => {
    const { callParenAfter } = await import("./fn-hover");
    expect(callParenAfter("#figure(", 3)).toBe(8);
    expect(callParenAfter("  image(\"a.png\")", 4)).toBe(8);
    expect(callParenAfter("#table.cell(x)", 9)).toBe(12);
    expect(callParenAfter("Une figure sans appel", 6)).toBeNull();
    expect(callParenAfter("#figure(", 7)).toBe(8); // juste avant la parenthèse
    expect(callParenAfter("a ( b", 2)).toBeNull();
  });
});
