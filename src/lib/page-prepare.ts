// Dessine d'avance une page à la taille de l'écran : la présentation et la fenêtre du public changent de page sans attendre.
import { api } from "../api";
import { fit } from "./page-loader";
import type { PageInfo } from "./second-window";

/** Page prête : déjà dessinée à la taille de l'écran (l'afficher est immédiat), et son image nette pour le zoom. */
export interface Ready { canvas: HTMLCanvasElement; url: string; own: boolean }

export async function prepare(root: string, pg: PageInfo & { kind?: string; url?: string | null }): Promise<Ready | null> {
  const ratio = window.devicePixelRatio || 1;
  // Déjà dessinée par l'aperçu, et nette à toute taille : rien à redemander au moteur.
  let url = pg.kind === "svg" ? pg.url : undefined;
  const own = !url;
  if (!url) {
    const r = await api.renderPage(root, pg.index, pg.hash, Math.min(4096, Math.round(window.screen.width * ratio * 2)));
    if (!r) return null;
    url = r.kind === "svg" ? URL.createObjectURL(new Blob([r.data], { type: "image/svg+xml" })) : r.data;
  }
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    const css = fit(pg.width, pg.height, window.screen.width, window.screen.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(css.w * ratio);
    canvas.height = Math.round(css.h * ratio);
    canvas.className = "absolute inset-0 h-full w-full object-contain";
    const g = canvas.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(im, 0, 0, canvas.width, canvas.height);
    return { canvas, url, own };
  } catch (e) {
    if (own) URL.revokeObjectURL(url);
    throw e;
  }
}

export function release(r: Ready) {
  r.canvas.width = r.canvas.height = 0; // rend la mémoire tout de suite
  if (r.own && r.url.startsWith("blob:")) URL.revokeObjectURL(r.url);
}
