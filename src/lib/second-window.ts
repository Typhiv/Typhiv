// Deuxième fenêtre : l'aperçu seul (à poser sur un deuxième écran) ou les diapositives vues par le public (l'écran du présentateur reste dans Typhiv).
// La fenêtre principale reste la seule à compiler : elle annonce les pages, l'autre les dessine. Règles sans effet de bord, testées seules.

export type WindowKind = "preview" | "slides";
/** Noms repris dans capabilities/default.json et cmd_video.rs. */
export const WINDOW_LABEL: Record<WindowKind, string> = { preview: "apercu", slides: "diapositives" };

/** Messages échangés entre les fenêtres (évènements Tauri). */
export const EV = {
  pages: "typhiv-pages", hello: "typhiv-hello", present: "typhiv-present", go: "typhiv-present-go",
  /** Fenêtre des diapositives : plein écran ou retour. */
  full: "typhiv-present-full",
  /** Calque d'annotations en mémoire (→ présentateur et public) et changements (présentateur → principale). */
  layer: "typhiv-layer", layerOp: "typhiv-layer-op",
  /** Pointeur laser (page à partir de 1, position en points ; null : caché), et écran noir / blanc demandé par le présentateur. */
  laser: "typhiv-laser", screen: "typhiv-screen",
  /** Note retouchée dans l'écran du présentateur (→ principale), et la réponse (→ présentateur). */
  /** « Quitter la présentation » depuis l'écran du présentateur. */
  quit: "typhiv-present-quit",
  noteEdit: "typhiv-note-edit", noteDone: "typhiv-note-done",
  /** Note en cours de frappe (→ principale, qui la garde en mémoire), et toutes les notes en attente (→ présentateur). */
  noteDraft: "typhiv-note-draft", noteDrafts: "typhiv-note-drafts",
  /** Vidéos de la diapositive montrée (fenêtre où elles jouent → présentateur) et commandes (présentateur → cette fenêtre). */
  videos: "typhiv-videos", videoOp: "typhiv-video-op",
} as const;
/**
 * Note tapée, pas encore dans le document. `first` / `last` : pages de la diapositive (à partir de 0) ; `slide` : son numéro ;
 * `hash` : image de la première page, pour la retrouver ; `was` : le texte qu'elle avait (null : il n'y en avait pas).
 */
export interface NoteDraft { first: number; last: number; slide: number; hash: string; text: string; was: string | null }
export interface NoteDraftMsg { root: string; first: number; draft: NoteDraft | null }
export interface NoteDraftsMsg { root: string; drafts: NoteDraft[] }
export interface NoteSaveMsg { root: string; draft: NoteDraft }
export interface NoteDoneMsg { root: string; first: number; text: string; ok: boolean; error?: string }
/** Lecteur d'une vidéo, vu de l'écran du présentateur (temps en secondes). `ready` : elle peut être lancée. */
export interface PlayerState {
  key: string; name: string; ready: boolean; paused: boolean; muted: boolean; t: number; d: number;
  /** De 0 à 1, et vitesse (1 : normale). */
  volume: number; rate: number;
  /** Pour la montrer aussi au présentateur, sans son : ce qui est écrit dans `#video("…")`, le début du passage, sa place sur la page (points). */
  source: string; start: number; box: { x: number; y: number; width: number; height: number };
  /** Déjà lancée : avant, l'image de la diapositive suffit. */
  started: boolean;
}
export interface VideosMsg { root: string; videos: PlayerState[] }
/** `seek` : en secondes depuis le début du passage montré. */
export type PlayerOp = "toggle" | "mute" | "restart" | { volume: number } | { rate: number } | { seek: number };
export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
/** `key` absent : la première vidéo de la diapositive. */
export interface VideoOpMsg { root: string; key?: string; op: PlayerOp }
import type { NotePlace, VideoMark } from "../api";
export interface PageInfo { index: number; hash: string; width: number; height: number; notes?: string; group?: number; noteAt?: NotePlace; videos?: VideoMark[] }
export interface PagesMsg { root: string; pages: PageInfo[] }
/** `screen` : ce que voit le public (noir ou blanc : la page est cachée). */
export type Screen = "page" | "black" | "white";
export interface PresentMsg { root: string; i: number; n: number; on: boolean; screen?: Screen; /** vidéos vérifiées : elles peuvent être montrées */ videos?: boolean }
export interface LaserMsg { root: string; at: { page: number; x: number; y: number } | null }
export type LayerOp =
  | { kind: "add" | "replace"; page: number; ann: unknown }
  | { kind: "remove"; page: number; id: string }
  | { kind: "clear"; page: number };

/** Adresse de la page de la deuxième fenêtre (même application, autre affichage). */
export function windowUrl(kind: WindowKind, root: string): string {
  return `index.html?${new URLSearchParams({ w: kind, root }).toString()}`;
}

/** Cette fenêtre est-elle une deuxième fenêtre ? (null : la fenêtre principale) */
export function windowParams(search: string): { kind: WindowKind; root: string } | null {
  const p = new URLSearchParams(search);
  const kind = p.get("w"), root = p.get("root");
  return (kind === "preview" || kind === "slides") && root ? { kind, root } : null;
}

/** Ce qu'il faut annoncer d'une page (sans son image : l'autre fenêtre la redemande au moteur). */
export const pageInfos = (pages: PageInfo[]): PageInfo[] =>
  pages.map(({ index, hash, width, height, notes, group, noteAt, videos }) => ({ index, hash, width, height, ...(notes ? { notes } : {}), ...(group != null ? { group } : {}), ...(noteAt ? { noteAt } : {}), ...(videos?.length ? { videos } : {}) }));

/** Chronomètre « 4:05 », « 1:02:09 » (heures seulement au-delà d'une heure). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (x: number) => String(x).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** Temps écoulé d'un chronomètre qu'on peut mettre en pause : `since` = départ (null : en pause), `kept` = temps déjà compté. */
export interface Timer { since: number | null; kept: number }
export const elapsed = (t: Timer, now: number) => t.kept + (t.since === null ? 0 : now - t.since);
export const pause = (t: Timer, now: number): Timer => (t.since === null ? { since: now, kept: t.kept } : { since: null, kept: elapsed(t, now) });

/** Page voulue après une touche dans l'écran du présentateur (null : touche sans effet). */
export function keyStep(key: string, i: number, n: number): number | null {
  const last = Math.max(n - 1, 0);
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) return Math.min(i + 1, last);
  if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) return Math.max(i - 1, 0);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return null;
}

/**
 * Suit la taille d'un élément, à donner comme `ref` : l'observation commence quand l'élément apparaît. L'écran du présentateur ne dessine
 * ses cadres qu'une fois la présentation annoncée ; mesurés seulement à l'ouverture de la fenêtre, ils restaient à zéro et les pages vides.
 */
export function sizeWatcher(set: (s: { w: number; h: number }) => void): (el: Element | null) => void {
  let ro: ResizeObserver | null = null;
  return (el) => {
    ro?.disconnect();
    ro = null;
    if (!el) return;
    ro = new ResizeObserver(([e]) => e && set({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
  };
}
