// Conversions (Word, Excel, PowerPoint, PDF, LaTeX): report sentences. The keys come from crates/typhive-core/src/convert.
import { t } from "../i18n";

export type ConvertNote = [key: string, count: number];
export interface ImportReport { root: string; main: string; pages: number; ok: boolean; error: string | null; notes: ConvertNote[] }
export interface OfficeExport { file: string; bytes: number; count: number; notes: ConvertNote[] }
export type OfficeKind = "pptx" | "docx" | "xlsx";

export const IMPORT_EXTENSIONS = ["docx", "docm", "pptx", "pptm", "xlsx", "xlsm", "pdf", "tex"];
/** Setting: the chosen Word template (path), and whether it is used (`on`). */
export const WORD_MODEL_PREF = "wordModel";
export const wordModel = (prefs: Record<string, unknown>): { file: string; on: boolean } => {
  const v = prefs[WORD_MODEL_PREF] as { file?: unknown; on?: unknown } | undefined;
  const file = typeof v?.file === "string" ? v.file : "";
  return { file, on: !!file && v?.on === true };
};

export const isImportable = (path: string) => IMPORT_EXTENSIONS.includes(path.split(".").pop()?.toLowerCase() ?? "");

/** `{x}`: what follows the colon in the key (name of a font, of a command…). */
export const NOTES: Record<string, string> = {
  // Word
  deleted: "Texte supprimé dans le suivi des modifications : pas repris.",
  comments: "Commentaires de Word : pas repris.",
  textbox: "Zone de texte : remise dans le fil du document.",
  floating: "Image flottante (le texte tournait autour) : remise dans le fil du document.",
  smartart: "Graphique SmartArt : à refaire (Typhiv a des schémas semblables : tapez /schema).",
  chart: "Graphique d'Office : à refaire, ou à coller en image.",
  shape: "Forme dessinée : pas reprise.",
  header: "En-tête ou pied de page que Typst ne peut pas reproduire : pas repris.",
  header_image: "Image dans l'en-tête ou le pied de page : à remettre dans Word.",
  image: "Image illisible : pas reprise.",
  model_headings: "Votre modèle Word n'a pas de style « Titre 1 » : les titres ont l'allure habituelle de Typhiv.",
  // Excel
  drawings: "Images et dessins posés sur une feuille Excel : pas repris.",
  formula: "Formule Excel sans résultat enregistré : case à compléter.",
  hidden_cells: "Lignes ou colonnes masquées dans Excel : pas reprises.",
  // PowerPoint
  hidden: "Diapositive masquée : pas reprise.",
  animation: "Animations de PowerPoint : pas reprises (Typhiv fait apparaître les points avec /pas-a-pas).",
  video: "Vidéo : seule son image est reprise ; ajoutez la vidéo avec /video.",
  // LaTeX
  newenv: "Environnement LaTeX défini dans le document : à vérifier.",
  labels: "Plusieurs étiquettes au même endroit : la première est gardée.",
  cite: "Citation absente de la bibliographie : laissée entre crochets.",
  ref: "Renvoi vers une étiquette introuvable : laissé en texte.",
  cmd: "Commande LaTeX inconnue : {x}",
  env: "Bloc LaTeX sans équivalent, laissé en code : {x}",
  missing: "Fichier introuvable à côté du document : {x}",
  // PDF
  pdf: "Un PDF ne dit pas ce qui est un titre ou un paragraphe : Typhiv l'a deviné, relisez le résultat.",
  scan: "Page numérisée (une photo) : reprise en image, son texte ne peut pas être modifié.",
  ocr: "Texte reconnu par un scanner : des fautes de lecture sont possibles.",
  turned: "Texte écrit de travers ou à la verticale : pas repris.",
  drawing: "Dessin du PDF : affiché tel quel depuis le PDF d'origine.",
  formula_image: "Formule du PDF : affichée telle quelle depuis le PDF d'origine.",
  formula_text: "Formule dans une phrase : reprise en simple texte, à vérifier.",
  guess_table: "Tableau sans traits : colonnes devinées, à vérifier.",
  cut: "Fichier très long : seule la première partie est convertie.",
  // Everywhere
  format: "Image dans un format que Typst ne lit pas : {x}",
  font: "Police absente de cet ordinateur, remplacée : {x}",
  broken: "Passage que Typst refusait : laissé en texte visible, à corriger.",
  // Exports
  fontswap: "PowerPoint n'a pas cette police, une autre la remplace : {x}",
  pictured: "Dessin ou schéma : posé en image.",
  tables_cut: "Plus de 200 tableaux : seuls les 200 premiers sont écrits.",
  video_web: "Vidéo d'un site : un clic sur l'image ouvre le site.",
  video_missing: "Vidéo pas ajoutée (absente, pas autorisée, ou pas en MP4) : seule son image y est.",
};

/** What deserves a look, in sentences. */
export function noteLines(notes: ConvertNote[]): string[] {
  const groups = new Map<string, { what: string[]; count: number }>();
  for (const [key, count] of notes) {
    const at = key.indexOf(":");
    const kind = at < 0 ? key : key.slice(0, at);
    const g = groups.get(kind) ?? { what: [], count: 0 };
    if (at >= 0) g.what.push(key.slice(at + 1));
    g.count += count;
    groups.set(kind, g);
  }
  return [...groups].map(([kind, g]) => {
    const phrase = NOTES[kind];
    if (!phrase) return `${kind}${g.what.length ? ` : ${g.what.join(", ")}` : ""}`;
    const names = g.what.slice(0, 8).join(", ") + (g.what.length > 8 ? "…" : "");
    return t(phrase, { x: names }) + (!g.what.length && g.count > 1 ? ` (${g.count} ×)` : "");
  });
}

/** Suggested project name: that of the file. */
export const nameFrom = (path: string) => (path.replace(/\\/g, "/").split("/").pop() ?? "").replace(/\.[^.]+$/, "").trim() || "document";
