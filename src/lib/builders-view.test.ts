// Fenêtres « Tableau » et « Formule » : ce qu'on voit à l'ouverture (tableau collé depuis Excel, boutons de formules).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: () => Promise.resolve(null) }));
(globalThis as { window?: unknown }).window ??= new EventTarget();
const { TableBuilder, MathBuilder } = await import("../components/Builders");

describe("fenêtres visuelles", { timeout: 30_000 }, () => {
  it("un tableau collé depuis Excel s'ouvre rempli, avec son code Typst", () => {
    const html = renderToStaticMarkup(createElement(TableBuilder, { root: "C:/p", initial: [["Nom", "Valeur"], ["U", "230 V"], ["I", "2.2 A"]] }));
    expect(html).toContain('value="230 V"');
    expect((html.match(/aria-label="Case /g) ?? []).length).toBe(6);
    const code = /data-testid="table-code">([^<]*)</.exec(html)?.[1]?.replace(/&quot;/g, '"');
    expect(code).toBe("#table(\n  columns: 2,\n  table.header([*Nom*], [*Valeur*]),\n  [U], [230 V],\n  [I], [2.2 A],\n)");
    expect(html).toContain("Insérer le tableau");
  });
  it("sans rien de collé : une grille vide de 3 × 3", () => {
    const html = renderToStaticMarkup(createElement(TableBuilder, { root: "C:/p" }));
    expect((html.match(/aria-label="Case /g) ?? []).length).toBe(9);
  });
  it("la formule propose fractions, intégrales, matrices et lettres grecques", () => {
    const html = renderToStaticMarkup(createElement(MathBuilder, { root: "C:/p" }));
    for (const s of ["Fraction : frac(a, b)", "Intégrale : integral_a^b f(x) dif x", "Ajouter la matrice", "Lettres grecques", "Centrée sur sa ligne"]) expect(html, s).toContain(s);
    expect(html).toMatch(/Insérer la formule/);
  });
});
