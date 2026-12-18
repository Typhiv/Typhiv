// Deuxième fenêtre : l'aperçu seul (à poser sur un deuxième écran) ou l'écran du présentateur (page actuelle, suivante, chronomètre).
// La fenêtre principale reste la seule à compiler : elle annonce les pages, l'autre les dessine. Règles sans effet de bord, testées seules.

export type WindowKind = "preview" | "presenter";
export const WINDOW_LABEL: Record<WindowKind, string> = { preview: "apercu", presenter: "presentateur" };

/** Messages échangés entre les fenêtres (évènements Tauri). */
export const EV = { pages: "typhiv-pages", hello: "typhiv-hello", present: "typhiv-present", go: "typhiv-present-go" } as const;
export interface PageInfo { index: number; hash: string; width: number; height: number }
export interface PagesMsg { root: string; pages: PageInfo[] }
export interface PresentMsg { root: string; i: number; n: number; on: boolean }

/** Adresse de la page de la deuxième fenêtre (même application, autre affichage). */
export function windowUrl(kind: WindowKind, root: string): string {
  return `index.html?${new URLSearchParams({ w: kind, root }).toString()}`;
}

/** Cette fenêtre est-elle une deuxième fenêtre ? (null : la fenêtre principale) */
export function windowParams(search: string): { kind: WindowKind; root: string } | null {
  const p = new URLSearchParams(search);
  const kind = p.get("w"), root = p.get("root");
  return (kind === "preview" || kind === "presenter") && root ? { kind, root } : null;
}

/** Ce qu'il faut annoncer d'une page (sans son image : l'autre fenêtre la redemande au moteur). */
export const pageInfos = (pages: { index: number; hash: string; width: number; height: number }[]): PageInfo[] =>
  pages.map(({ index, hash, width, height }) => ({ index, hash, width, height }));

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
