// Avancement d'un projet : états d'un chapitre, compte et ordre d'affichage. Règles sans effet de bord, testées seules.
import type { Entry, ProgressState, ProgressStep } from "../api";

export const PROGRESS_NAMES: Record<ProgressState, string> = { todo: "À écrire", doing: "En cours", review: "À relire", done: "Fini" };
export const PROGRESS_STATES = Object.keys(PROGRESS_NAMES) as ProgressState[];
export const PROGRESS_COLORS: Record<ProgressState, string> = { todo: "var(--dim)", doing: "var(--acc)", review: "var(--warn)", done: "var(--ok)" };

/** Fichiers ajoutés par Typhiv lui-même : ce ne sont pas des chapitres. */
const HELPERS = new Set(["diapo.typ", "schemas.typ", "video.typ", "encadres.typ", "calque.typ", "annotations.typ", "annotations/annotations.typ"]);

/** Fichiers proposés dans la fenêtre : les documents Typst, dans l'ordre des dossiers. */
export const chapters = (tree: Entry[]): string[] => tree.filter((e) => !e.is_dir && e.kind === "typst" && !HELPERS.has(e.path) && !e.path.startsWith("communs/")).map((e) => e.path);

export const progressCount = (steps: ProgressStep[]) => ({ done: steps.filter((s) => s.state === "done").length, total: steps.length });
