// Second window (preview alone, audience slides) seen from the main window: open it, announce the pages to it
// after each compilation and the page being presented. See src/lib/second-window.ts and components/SecondWindow.tsx.
import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { t } from "../i18n";
import { EV, pageInfos, WINDOW_LABEL, windowUrl, type PresentMsg, type WindowKind } from "../lib/second-window";
import { getProject, toast, useStore } from "../store";

let used = false; // no second window opened since startup: nothing to announce
let present: PresentMsg | null = null;
/** Project shown by each open second window (key: window label). */
const shown = new Map<string, string>();

/**
 * Project presented with the presenter screen (null: none): it is in Typhiv, the audience only sees the slides window.
 * `open`: that window exists. Closed by hand, the presentation goes on and a button reopens it.
 */
export const usePresenter = create<{ root: string | null; open: boolean }>(() => ({ root: null, open: false }));
const forget = (label: string) => { shown.delete(label); if (label === WINDOW_LABEL.slides) usePresenter.setState({ open: false }); };

const destroy = async (label: string) => {
  const w = await WebviewWindow.getByLabel(label).catch(() => null);
  await w?.destroy().catch(() => {});
};

/** Project closed: its second window has nothing left to show, it closes with it. */
function closeOrphans(panes: string[]) {
  const r = usePresenter.getState().root;
  if (r && !panes.includes(r)) usePresenter.setState({ root: null });
  for (const [label, root] of [...shown]) {
    if (panes.includes(root)) continue;
    forget(label);
    void destroy(label);
  }
}

/** Typhiv closes: the second windows first. Never holds the closing back more than a second. */
export async function closeSecondWindows() {
  if (!isTauri()) return;
  shown.clear();
  await Promise.race([Promise.all(Object.values(WINDOW_LABEL).map(destroy)), new Promise((r) => setTimeout(r, 1000))]);
}

const announcePages = (root: string) => {
  const p = getProject(root);
  if (p) void emit(EV.pages, { root, pages: pageInfos(p.compile.pages) }).catch(() => {});
};

/** Opens (or reopens for this project) the preview-only window, or the slides window (Typhiv becomes the presenter screen). */
export async function openSecondWindow(kind: WindowKind, root: string) {
  if (!isTauri()) return;
  used = true;
  const label = WINDOW_LABEL[kind];
  const old = await WebviewWindow.getByLabel(label).catch(() => null);
  if (old) await old.destroy().catch(() => {});
  if (!useStore.getState().panes.includes(root)) return; // project closed in the meantime
  shown.set(label, root);
  if (kind === "slides") usePresenter.setState({ root, open: true });
  const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
  const w = new WebviewWindow(label, {
    url: windowUrl(kind, root),
    title: kind === "preview" ? `${t("Aperçu")} — ${name}` : `${t("Diapositives")} — ${name}`,
    width: kind === "preview" ? 760 : 960, height: kind === "preview" ? 980 : 540, minWidth: 360, minHeight: 300,
    backgroundColor: "#12151c", zoomHotkeysEnabled: true, dragDropEnabled: false,
  });
  // Project closed while the window was opening: it did not exist yet, we close it now.
  void w.once("tauri://created", () => { if (!shown.has(label)) void destroy(label); });
  // Closed by hand (✕): the presenter screen says so. Checked a little later: it may have been reopened at once.
  void w.once("tauri://destroyed", () => setTimeout(() => void WebviewWindow.getByLabel(label).then((x) => { if (!x) forget(label); }).catch(() => {}), 300));
  void w.once("tauri://error", (e) => { forget(label); toast("error", t("Impossible d'ouvrir la fenêtre : {0}").replace("{0}", String(e.payload))); });
}

/** Presentation left: the slides window closes with it, the audience sees the wallpaper (the preview-only window stays). */
function closeSlides(root: string) {
  if (usePresenter.getState().root === root) usePresenter.setState({ root: null });
  if (shown.get(WINDOW_LABEL.slides) !== root) return;
  forget(WINDOW_LABEL.slides);
  void destroy(WINDOW_LABEL.slides);
}

/** The presentation announces the page shown (and its end) to the presenter screen and the audience window. */
export function announcePresent(msg: PresentMsg) {
  present = msg.on ? msg : null;
  if (!used) return;
  void emit(EV.present, msg).catch(() => {});
  if (!msg.on) closeSlides(msg.root);
}

/** Main window: to be called once at startup. */
export function watchSecondWindows() {
  if (!isTauri()) return;
  const last = new Map<string, string>();
  useStore.subscribe((s, before) => {
    if (!used) return;
    if (s.panes !== before.panes) closeOrphans(s.panes);
    for (const [root, p] of Object.entries(s.projects)) {
      const key = p.compile.pages.map((g) => `${g.hash}:${g.group ?? ""}:${g.notes ?? ""}:${g.noteAt ? JSON.stringify(g.noteAt) : ""}:${g.videos?.length ?? 0}`).join("\n");
      if (last.get(root) === key) continue;
      last.set(root, key);
      announcePages(root);
    }
  });
  // A second window just opened (or reloaded): it asks for the current state.
  void listen<{ root: string }>(EV.hello, (e) => {
    used = true;
    announcePages(e.payload.root);
    if (present?.root === e.payload.root) void emit(EV.present, present).catch(() => {});
    else closeSlides(e.payload.root); // presentation left while the window was opening
  }).catch(() => {});
}
