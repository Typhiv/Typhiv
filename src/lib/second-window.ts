// Second window: the preview alone (to place on a second screen) or the slides seen by the audience (the presenter screen stays in Typhiv).
// The main window remains the only one to compile: it announces the pages, the other one draws them. Rules without side effects, tested alone.

export type WindowKind = "preview" | "slides";
/** Names also used in capabilities/default.json and cmd_video.rs. */
export const WINDOW_LABEL: Record<WindowKind, string> = { preview: "apercu", slides: "diapositives" };

/** Messages exchanged between the windows (Tauri events). */
export const EV = {
  pages: "typhiv-pages", hello: "typhiv-hello", present: "typhiv-present", go: "typhiv-present-go",
  /** Slides window: full screen or back. */
  full: "typhiv-present-full",
  /** In-memory annotation layer (→ presenter and audience) and changes (presenter → main). */
  layer: "typhiv-layer", layerOp: "typhiv-layer-op",
  /** Laser pointer (page starting from 1, position in points; null: hidden), and black / white screen requested by the presenter. */
  laser: "typhiv-laser", screen: "typhiv-screen",
  /** Note edited in the presenter screen (→ main), and the answer (→ presenter). */
  /** "Leave the presentation" from the presenter screen. */
  quit: "typhiv-present-quit",
  noteEdit: "typhiv-note-edit", noteDone: "typhiv-note-done",
  /** Note being typed (→ main, which keeps it in memory), and all the pending notes (→ presenter). */
  noteDraft: "typhiv-note-draft", noteDrafts: "typhiv-note-drafts",
  /** Videos of the slide shown (window where they play → presenter) and controls (presenter → that window). */
  videos: "typhiv-videos", videoOp: "typhiv-video-op",
} as const;
/**
 * Note typed, not in the document yet. `first` / `last`: pages of the slide (starting from 0); `slide`: its number;
 * `hash`: image of the first page, to find it again; `was`: the text it had (null: there was none).
 */
export interface NoteDraft { first: number; last: number; slide: number; hash: string; text: string; was: string | null }
export interface NoteDraftMsg { root: string; first: number; draft: NoteDraft | null }
export interface NoteDraftsMsg { root: string; drafts: NoteDraft[] }
export interface NoteSaveMsg { root: string; draft: NoteDraft }
export interface NoteDoneMsg { root: string; first: number; text: string; ok: boolean; error?: string }
/** Player of a video, seen from the presenter screen (times in seconds). `ready`: it can be started. */
export interface PlayerState {
  key: string; name: string; ready: boolean; paused: boolean; muted: boolean; t: number; d: number;
  /** From 0 to 1, and speed (1: normal). */
  volume: number; rate: number;
  /**
   * To also show it to the presenter, without sound: what is written in `#video("…")`, the start of the passage,
   * its place on the page (points).
   */
  source: string; start: number; box: { x: number; y: number; width: number; height: number };
  /** Already started: before, the slide's image is enough. */
  started: boolean;
}
export interface VideosMsg { root: string; videos: PlayerState[] }
/** `seek`: in seconds from the start of the passage shown. */
export type PlayerOp = "toggle" | "mute" | "restart" | { volume: number } | { rate: number } | { seek: number };
export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
/** `key` absent: the first video of the slide. */
export interface VideoOpMsg { root: string; key?: string; op: PlayerOp }
import type { NotePlace, VideoMark } from "../api";
export interface PageInfo { index: number; hash: string; width: number; height: number; notes?: string; group?: number; noteAt?: NotePlace; videos?: VideoMark[]; folded?: boolean; enter?: string; reveal?: string }
export interface PagesMsg { root: string; pages: PageInfo[] }
/** `screen`: what the audience sees (black or white: the page is hidden). */
export type Screen = "page" | "black" | "white";
export interface PresentMsg { root: string; i: number; n: number; on: boolean; screen?: Screen; /** videos checked: they can be shown */ videos?: boolean; /** effects between slides and between steps */ transitions?: import("./transitions").Transitions }
export interface LaserMsg { root: string; at: { page: number; x: number; y: number } | null }
export type LayerOp =
  | { kind: "add" | "replace"; page: number; ann: unknown }
  | { kind: "remove"; page: number; id: string }
  | { kind: "clear"; page: number };

/** Address of the second window's page (same application, other display). */
export function windowUrl(kind: WindowKind, root: string): string {
  return `index.html?${new URLSearchParams({ w: kind, root }).toString()}`;
}

/** Is this window a second window? (null: the main window) */
export function windowParams(search: string): { kind: WindowKind; root: string } | null {
  const p = new URLSearchParams(search);
  const kind = p.get("w"), root = p.get("root");
  return (kind === "preview" || kind === "slides") && root ? { kind, root } : null;
}

/** What must be announced about a page (without its image: the other window asks the engine for it). */
export const pageInfos = (pages: PageInfo[]): PageInfo[] =>
  pages.map(({ index, hash, width, height, notes, group, noteAt, videos, folded, enter, reveal }) => ({ index, hash, width, height, ...(notes ? { notes } : {}), ...(group != null ? { group } : {}), ...(noteAt ? { noteAt } : {}), ...(videos?.length ? { videos } : {}), ...(folded ? { folded } : {}), ...(enter ? { enter } : {}), ...(reveal ? { reveal } : {}) }));

/** Stopwatch "4:05", "1:02:09" (hours only beyond an hour). */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (x: number) => String(x).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

/** Elapsed time of a stopwatch that can be paused: `since` = start (null: paused), `kept` = time already counted. */
export interface Timer { since: number | null; kept: number }
export const elapsed = (t: Timer, now: number) => t.kept + (t.since === null ? 0 : now - t.since);
export const pause = (t: Timer, now: number): Timer => (t.since === null ? { since: now, kept: t.kept } : { since: null, kept: elapsed(t, now) });

/** Page wanted after a key in the presenter screen (null: key without effect). */
export function keyStep(key: string, i: number, n: number): number | null {
  const last = Math.max(n - 1, 0);
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(key)) return Math.min(i + 1, last);
  if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(key)) return Math.max(i - 1, 0);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return null;
}

/**
 * Follows the size of an element, to give as `ref`: the observation starts when the element appears. The presenter screen only draws
 * its frames once the presentation is announced; measured only when the window opened, they stayed at zero and the pages empty.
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
