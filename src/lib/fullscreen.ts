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
}

export async function leaveFullscreen(): Promise<void> {
  if (windowFullscreen()) {
    if (isTauri()) await getCurrentWindow().setFullscreen(false).catch(() => {});
    return;
  }
  if (typeof document !== "undefined" && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
}
