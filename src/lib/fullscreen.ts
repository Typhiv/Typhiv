// Full screen of the presentation. On Linux, requesting full screen for the page made Typhiv close
// ("Aborted (core dumped)" with WebKitGTK, reported on the Typst forum): there, the window itself goes full screen.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";

/** Linux (not Android): full screen through the window rather than the page. */
export const windowFullscreen = (ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent) => /Linux/i.test(ua) && !/Android/i.test(ua);

export async function enterFullscreen(el: HTMLElement | null): Promise<void> {
  if (windowFullscreen()) {
    if (isTauri()) await getCurrentWindow().setFullscreen(true).catch(() => {});
    return;
  }
  await el?.requestFullscreen?.().catch(() => {});
  // Esc is used in the presentation (close the grid, put the pen down): without this lock, the built-in browser used it
  // to leave full screen, and the presentation closed. Holding Esc still leaves full screen.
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
