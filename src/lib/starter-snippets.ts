// Les cinq snippets de départ (store.rs, default_snippets) dans la langue de l'interface.
// Seuls les textes d'origine sont traduits : un nom ou un code changé par l'utilisateur reste tel qu'il l'a écrit.
import type { Snippet } from "../api";
import type { UiLang } from "../i18n";

type Three = Record<UiLang, string>;
const same = (s: string): Three => ({ fr: s, en: s, de: s });
const LAYOUT: Three = { fr: "Mise en page", en: "Layout", de: "Layout" };
const figure = (caption: string) => `#figure(\n  image("assets/image.png", width: 80%),\n  caption: [${caption}],\n)\n`;
const columns = (text: string) => `#columns(2)[\n  ${text}\n]\n`;

export const STARTERS: Record<string, { name: Three; category: Three; body?: Three }> = {
  tbl: { name: { fr: "Tableau 3 colonnes", en: "3-column table", de: "Tabelle mit 3 Spalten" }, category: { fr: "Tableaux", en: "Tables", de: "Tabellen" } },
  eq: { name: { fr: "Équation centrée", en: "Centered equation", de: "Zentrierte Gleichung" }, category: { fr: "Maths", en: "Math", de: "Mathematik" } },
  fig: { name: { fr: "Figure avec légende", en: "Figure with caption", de: "Abbildung mit Beschriftung" }, category: LAYOUT, body: { fr: figure("Légende"), en: figure("Caption"), de: figure("Beschriftung") } },
  col: { name: { fr: "Deux colonnes", en: "Two columns", de: "Zwei Spalten" }, category: LAYOUT, body: { ...same(columns("Text…")), fr: columns("Texte…") } },
  page: { name: { fr: "Page A4 avec marges", en: "A4 page with margins", de: "A4-Seite mit Rändern" }, category: LAYOUT },
};

export function startersIn(list: Snippet[], lang: UiLang): Snippet[] {
  return list.map((s) => {
    const k = Object.prototype.hasOwnProperty.call(STARTERS, s.id) ? STARTERS[s.id] : undefined;
    if (!k) return s;
    const pick = (now: string, x?: Three) => (x && Object.values(x).includes(now) ? x[lang] : now);
    return { ...s, name: pick(s.name, k.name), category: pick(s.category, k.category), body: pick(s.body, k.body) };
  });
}
