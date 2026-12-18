// Deuxième fenêtre : ce qu'elle montre avant que la fenêtre principale ne lui ait annoncé les pages.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));
(globalThis as { window?: unknown }).window ??= new EventTarget();
const { PreviewOnly, Presenter } = await import("../components/SecondWindow");

describe("deuxième fenêtre (affichage)", { timeout: 30_000 }, () => {
  it("aperçu seul : nom du projet, zoom, attente de la fenêtre principale", () => {
    const html = renderToStaticMarkup(createElement(PreviewOnly, { root: "C:/Cours/Rapport final" }));
    for (const s of ["Rapport final", "100 %", "En attente de la fenêtre principale…", "Suit la fenêtre principale à chaque compilation"]) expect(html, s).toContain(s);
  });
  it("présentateur : chronomètre parti de zéro, invitation à lancer la présentation", () => {
    const html = renderToStaticMarkup(createElement(Presenter, { root: "C:/p" }));
    expect(/data-testid="presenter-timer">([^<]*)</.exec(html)?.[1]).toBe("0:00");
    expect(html).toContain("Lancez la présentation (F5) dans la fenêtre principale.");
    expect(html).toContain("⏸ Pause");
  });
});
