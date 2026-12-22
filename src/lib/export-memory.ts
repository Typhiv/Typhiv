// Réglages d'export enregistrés : chaque projet se souvient de son dernier export (format, fichier, résolution).
// « Comme la dernière fois » refait le même export en un clic, au même endroit. Règles sans effet de bord, testées seules.
import { t } from "../i18n";
import { pathKey } from "./pinned";

/** Le document ressemble à une présentation (notes, étapes, ou pages en largeur) : le polycopié est proposé. */
export const looksLikeSlides = (pages: { width: number; height: number; notes?: string; group?: number }[]) =>
  pages.some((p) => p.notes || p.group != null) || (pages.length > 0 && pages[0]!.width > pages[0]!.height * 1.15);

/** Réglage : dossier du projet → dernier export. */
export const EXPORT_PREF = "exportLast";
export interface LastExport { format: "pdf" | "pdfa" | "png" | "svg" | "handout" | "handout-notes"; dest: string; ppi: number }

const FORMATS = ["pdf", "pdfa", "png", "svg", "handout", "handout-notes"];
const NAMES: Record<string, string> = { pdfa: "PDF/A", handout: "Polycopié", "handout-notes": "Polycopié avec notes" };
const valid = (v: unknown): v is LastExport => {
  const x = v as LastExport;
  return !!x && typeof x === "object" && FORMATS.includes(x.format) && typeof x.dest === "string" && x.dest.length > 0 && typeof x.ppi === "number";
};

export function lastExport(prefs: Record<string, unknown>, root: string): LastExport | null {
  const all = prefs[EXPORT_PREF];
  if (!all || typeof all !== "object" || Array.isArray(all)) return null;
  for (const [k, v] of Object.entries(all as Record<string, unknown>)) if (pathKey(k) === pathKey(root) && valid(v)) return v;
  return null;
}

/** Table des derniers exports avec celui-ci (au plus 60 projets : la liste ne grossit pas sans fin). */
export function rememberExport(prefs: Record<string, unknown>, root: string, e: LastExport): Record<string, LastExport> {
  const all = prefs[EXPORT_PREF];
  const old = all && typeof all === "object" && !Array.isArray(all) ? Object.entries(all as Record<string, unknown>).filter(([k, v]) => pathKey(k) !== pathKey(root) && valid(v)) : [];
  return Object.fromEntries([...old.slice(-59), [root, e]]) as Record<string, LastExport>;
}

/** « PDF → rapport.pdf » : ce que refera le bouton. */
export function exportLabel(e: LastExport): string {
  const name = e.dest.replace(/\\/g, "/").split("/").pop() ?? e.dest;
  return `${NAMES[e.format] ? t(NAMES[e.format]!) : e.format.toUpperCase()} → ${name}`;
}
