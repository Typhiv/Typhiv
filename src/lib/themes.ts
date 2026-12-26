// Ready-made themes of presentations. What is written is in crates/typhive-core/src/theme.rs (`theme.typ` file of the project).
import type { ThemeChoice } from "../api";

export interface ThemeDef { id: string; label: string; accent: string; background: string; ink: string; titles: ThemeChoice["titles"]; /** Tried in this order, among the fonts of the computer. */ fonts: string[] }

const SANS = ["Segoe UI", "Helvetica Neue", "Noto Sans", "Ubuntu", "DejaVu Sans", "Arial"];
const SERIF = ["Georgia", "Libertinus Serif"];

/** White on `accent` and `accent` on `background` are always readable (checked by a test). */
export const THEMES: ThemeDef[] = [
  { id: "clair", label: "Clair", accent: "#1f5f8b", background: "#f7f9fc", ink: "#1d2530", titles: "simple", fonts: SANS },
  { id: "nuit", label: "Nuit", accent: "#4b7fd1", background: "#10151f", ink: "#eef1f6", titles: "simple", fonts: SANS },
  { id: "papier", label: "Papier", accent: "#8a3b12", background: "#fbf7ef", ink: "#2b2320", titles: "trait", fonts: SERIF },
  { id: "foret", label: "Forêt", accent: "#1f6b45", background: "#f4f8f4", ink: "#1c2a22", titles: "bandeau", fonts: SANS },
  { id: "prune", label: "Prune", accent: "#7a2a6b", background: "#fcf8fb", ink: "#2a1f29", titles: "trait", fonts: SANS },
  { id: "ardoise", label: "Ardoise", accent: "#23867c", background: "#141d22", ink: "#e9f0f0", titles: "bandeau", fonts: SANS },
  { id: "soleil", label: "Soleil", accent: "#b3470a", background: "#fffaf0", ink: "#33261a", titles: "bandeau", fonts: SANS },
  { id: "sobre", label: "Noir et blanc", accent: "#111111", background: "#ffffff", ink: "#111111", titles: "centre", fonts: SERIF },
];

export const TITLE_SIZE = 34;
export const TITLE_STYLES: [ThemeChoice["titles"], string][] = [["simple", "Simples"], ["trait", "Soulignés"], ["bandeau", "Dans un bandeau"], ["centre", "Centrés"]];
export const FOOTERS: [ThemeChoice["footer"], string][] = [["document", "Celui du document"], ["titre-numero", "Titre et numéro"], ["numero", "Numéro seulement"], ["aucun", "Rien"]];

/** `keep`: what the user already chose (footer, sizes) stays when trying another theme. */
export function choiceOf(d: ThemeDef, fonts: string[], keep: Pick<ThemeChoice, "footer" | "size" | "title_size">): ThemeChoice {
  const has = new Map(fonts.map((f) => [f.toLowerCase(), f]));
  const font = d.fonts.map((f) => has.get(f.toLowerCase())).find(Boolean) ?? null;
  return { ...keep, accent: d.accent, background: d.background, ink: d.ink, titles: d.titles, font };
}

/** Settings of a `theme.typ` already in the project; `null`: it is not Typhiv's. */
export function readTheme(text: string): ThemeChoice | null {
  const get = (name: string) => new RegExp(`^#let ${name} = (.*?)(?: //.*)?$`, "m").exec(text.replace(/\r/g, ""))?.[1]?.trim();
  const color = (n: string) => /^rgb\("(#[0-9a-f]{6})"\)$/i.exec(get(n) ?? "")?.[1];
  const word = <T extends string>(n: string, all: [T, string][]) => all.find(([k]) => `"${k}"` === get(n))?.[0];
  const pt = (n: string) => { const m = /^([\d.]+)pt$/.exec(get(n) ?? ""); return m ? Number(m[1]) : null; };
  const [accent, background, ink] = [color("accent"), color("fond"), color("encre")];
  const titles = word("style-titres", TITLE_STYLES), footer = word("bas-de-page", FOOTERS), title_size = pt("taille-titres");
  if (!accent || !background || !ink || !titles || !footer || !title_size) return null;
  return { accent, background, ink, titles, footer, title_size, size: pt("taille"), font: /^\(?"([^"]+)"/.exec(get("police") ?? "")?.[1] ?? null };
}

/** Footer to offer first: the one the document already draws, if there is one. */
export const firstFooter = (main: string): ThemeChoice["footer"] => (/^\s*footer:/m.test(main) || /#set page\([^\n]*footer:/.test(main) ? "document" : "titre-numero");
