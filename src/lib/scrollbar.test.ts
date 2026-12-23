// Barres de défilement : visibles dans les deux thèmes, sur chaque fond où elles apparaissent (contraste WCAG d'au moins 3).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/index.css", "utf8");
const theme = (from: string) => Object.fromEntries([...css.slice(css.indexOf(from), css.indexOf("\n}", css.indexOf(from))).matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]));
const light = (c: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

describe("barres de défilement", () => {
  for (const [name, from] of [["sombre", ':root[data-theme="dark"]'], ["clair", ':root[data-theme="light"]']] as const) {
    const v = theme(from);
    for (const bg of ["bg", "pane", "raise", "preview-bg"]) it(`thème ${name}, sur --${bg}`, () => {
      expect(contrast(v["scroll"]!, v[bg]!)).toBeGreaterThanOrEqual(3);
      expect(contrast(v["scroll-on"]!, v[bg]!)).toBeGreaterThan(contrast(v["scroll"]!, v[bg]!));
    });
  }
  it("la même règle sert à la verticale et à l'horizontale", () => {
    expect(css).toMatch(/::-webkit-scrollbar \{ width: (\d+px); height: \1; \}/);
    expect(css).toMatch(/::-webkit-scrollbar-thumb \{ background: var\(--scroll\)/);
  });
});
