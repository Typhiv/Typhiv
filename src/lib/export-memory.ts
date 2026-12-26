// Saved export settings: each project remembers its last export (format, file, resolution).
// "Like last time" does the same export again in one click, at the same place. Rules without side effects, tested alone.
import { t } from "../i18n";
import { pathKey } from "./pinned";

/** The document looks like a presentation (notes, steps, or wide pages): the handout is offered. */
export const looksLikeSlides = (pages: { width: number; height: number; notes?: string; group?: number }[]) =>
  pages.some((p) => p.notes || p.group != null) || (pages.length > 0 && pages[0]!.width > pages[0]!.height * 1.15);

/** Setting: project folder → last export. */
export const EXPORT_PREF = "exportLast";
export interface LastExport { format: "pdf" | "pdfa" | "pdfua" | "png" | "svg" | "handout" | "handout-notes"; dest: string; ppi: number }

const FORMATS = ["pdf", "pdfa", "pdfua", "png", "svg", "handout", "handout-notes"];
const NAMES: Record<string, string> = { pdfa: "PDF/A", pdfua: "PDF accessible", handout: "Polycopié", "handout-notes": "Polycopié avec notes" };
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

/** Table of the last exports with this one (60 projects at most: the list does not grow endlessly). */
export function rememberExport(prefs: Record<string, unknown>, root: string, e: LastExport): Record<string, LastExport> {
  const all = prefs[EXPORT_PREF];
  const old = all && typeof all === "object" && !Array.isArray(all) ? Object.entries(all as Record<string, unknown>).filter(([k, v]) => pathKey(k) !== pathKey(root) && valid(v)) : [];
  return Object.fromEntries([...old.slice(-59), [root, e]]) as Record<string, LastExport>;
}

/** "PDF → rapport.pdf": what the button will do again. */
export function exportLabel(e: LastExport): string {
  const name = e.dest.replace(/\\/g, "/").split("/").pop() ?? e.dest;
  return `${NAMES[e.format] ? t(NAMES[e.format]!) : e.format.toUpperCase()} → ${name}`;
}
