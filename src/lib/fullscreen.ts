// Plein écran de la présentation. Sous Linux, demander le plein écran à la page faisait fermer Typhiv
// (« Aborted (core dumped) » avec WebKitGTK, signalé sur le forum Typst) : là, c'est la fenêtre qui passe en plein écran.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";

/** Linux (pas Android) : plein écran par la fenêtre plutôt que par la page. */
export const windowFullscreen = (ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent) => /Linux/i.test(ua) && !/Android/i.test(ua);

export async function enterFullscreen(el: HTMLElement | null): Promise<void> {
  if (windowFullscreen()) {
    if (isTauri()) await getCurrentWindow().setFullscreen(true).catch(() => {});
    return;
  }
  await el?.requestFullscreen?.().catch(() => {});
  // Échap sert dans la présentation (fermer la grille, poser le stylo) : sans ce verrou, le navigateur intégré s'en servait
  // pour quitter le plein écran, et la présentation se fermait. Garder Échap appuyé quitte quand même le plein écran.
  await keyboard()?.lock?.(["Escape"]).catch(() => {});
}

const keyboard = () => (typeof navigator === "undefined" ? undefined : (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void>; unlock?: () => void } }).keyboard);

export async function leaveFullscreen(): Promise<void> {
  if (windowFullscreen()) {
    if (isTauri()) await getCurrentWindow().setFullscreen(false).catch(() => {});
    return;
  }
  keyboard()?.unlock?.();
  if (typeof document !== "undefined" && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
}
