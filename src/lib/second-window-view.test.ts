// Deuxième fenêtre : ce qu'elle montre avant que la fenêtre principale ne lui ait annoncé les pages.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));
(globalThis as { window?: unknown }).window ??= new EventTarget();
const { PreviewOnly } = await import("../components/SecondWindow");
const { Presenter } = await import("../components/Presenter");
const { Audience } = await import("../components/Audience");
const { sizeWatcher } = await import("./second-window");

describe("deuxième fenêtre (affichage)", { timeout: 30_000 }, () => {
  it("aperçu seul : nom du projet, zoom, attente de la fenêtre principale", () => {
    const html = renderToStaticMarkup(createElement(PreviewOnly, { root: "C:/Cours/Rapport final" }));
    for (const s of ["Rapport final", "100 %", "En attente de la fenêtre principale…", "Suit la fenêtre principale à chaque compilation"]) expect(html, s).toContain(s);
  });
  it("présentateur : chronomètre parti de zéro ; fenêtre des diapositives fermée : c'est dit, avec un bouton", () => {
    const html = renderToStaticMarkup(createElement(Presenter, { root: "C:/p" }));
    expect(/data-testid="presenter-timer"[^>]*>([^<]*)</.exec(html)?.[1]).toBe("0:00");
    expect(html).toContain("⏸ Pause");
    expect(html).not.toContain("La rouvrir");
    expect(renderToStaticMarkup(createElement(Presenter, { root: "C:/p", closed: true }))).toContain("La rouvrir (P)");
  });
  it("fenêtre du public : aucun bouton, ni note, ni chronomètre", () => {
    const html = renderToStaticMarkup(createElement(Audience, { root: "C:/p" }));
    expect(html).toContain("Glissez cette fenêtre vers l&#x27;écran du public");
    expect(html).not.toMatch(/<button|presenter-|textarea/);
  });
  it("cadre apparu après l'ouverture de la fenêtre : il est mesuré quand même (sinon les pages du présentateur restent vides)", () => {
    const seen: { el: unknown; on: boolean; fire: (w: number, h: number) => void }[] = [];
    vi.stubGlobal("ResizeObserver", class {
      me?: (typeof seen)[number];
      constructor(readonly cb: (e: unknown[]) => void) {}
      observe(el: unknown) { seen.push(this.me = { el, on: true, fire: (w, h) => this.cb([{ contentRect: { width: w, height: h } }]) }); }
      disconnect() { if (this.me) this.me.on = false; }
    });
    const got: unknown[] = [], ref = sizeWatcher((s) => got.push(s));
    ref(null); // la fenêtre s'ouvre : la présentation n'est pas encore annoncée
    expect(seen).toHaveLength(0);
    const a = {} as Element, b = {} as Element;
    ref(a);
    seen[0]!.fire(800, 450);
    expect(got).toEqual([{ w: 800, h: 450 }]);
    ref(null); ref(b); // présentation terminée, puis relancée
    expect(seen.map((s) => [s.el === a || s.el === b, s.on])).toEqual([[true, false], [true, true]]);
    seen[1]!.fire(640, 360);
    expect(got.at(-1)).toEqual({ w: 640, h: 360 });
    vi.unstubAllGlobals();
  });
});
