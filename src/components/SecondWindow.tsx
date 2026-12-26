// Second window: the preview alone (for a second screen) or the slides seen by the audience (Audience.tsx).
// It compiles nothing: the main window announces the pages to it, and it has them drawn by the engine.
import { useEffect, useState } from "react";
import { api } from "../api";
import { detectLang, startI18n, type UiLang } from "../i18n";
import type { WindowKind } from "../lib/second-window";
import { previewPages } from "../lib/slides";
import { Audience } from "./Audience";
import { Page } from "./PageImage";
import { usePages, useSize } from "./Presenter";

/** Name of the project (last folder of the path, with / or \\). */
export const projectName = (root: string) => root.split(/[\\/]/).filter(Boolean).pop() ?? root;

export function PreviewOnly({ root }: { root: string }) {
  const pages = usePages(root);
  const [box, size] = useSize();
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(z * 1.25, 5));
      else if (e.key === "-") setZoom((z) => Math.max(z / 1.25, 0.2));
      else if (e.key === "0") setZoom(1);
      else return;
      e.preventDefault();
    };
    const w = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom((z) => Math.min(5, Math.max(0.2, z * Math.exp(-e.deltaY / 300)))); } };
    window.addEventListener("keydown", k, true);
    window.addEventListener("wheel", w, { passive: false });
    return () => { window.removeEventListener("keydown", k, true); window.removeEventListener("wheel", w); };
  }, []);
  const width = Math.max(120, (size.w - 32) * zoom);
  return (
    <div className="flex h-screen flex-col bg-bg text-fg">
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-[12px] text-dim">
        <span className="truncate font-medium text-fg" data-no-i18n>{projectName(root)}</span>
        <span className="flex-1" />
        <span>Suit la fenêtre principale à chaque compilation</span>
        <button className="rounded px-1.5 hover:bg-line" title="Réduire (Ctrl −)" onClick={() => setZoom((z) => Math.max(z / 1.25, 0.2))}>−</button>
        <button className="rounded px-1.5 hover:bg-line" data-no-i18n onClick={() => setZoom(1)}>{Math.round(zoom * 100)} %</button>
        <button className="rounded px-1.5 hover:bg-line" title="Agrandir (Ctrl +)" onClick={() => setZoom((z) => Math.min(z * 1.25, 5))}>+</button>
      </div>
      <div ref={box} className="flex-1 overflow-auto bg-[#2a2f3a] py-4">
        {pages === null ? <p className="p-6 text-center text-dim">En attente de la fenêtre principale…</p>
          : pages.length === 0 ? <p className="p-6 text-center text-dim">Rien à afficher : le document n'est pas encore compilé.</p>
          : size.w > 0 && <div className="space-y-4">{previewPages(pages).map((pg, i) => <Page key={pg.index} root={root} pg={pg} width={width} eager={i < 2} label={`Page ${i + 1}`} />)}</div>}
      </div>
    </div>
  );
}

/** Entry point of the second window: language and theme as in the main window, then the requested display. */
export function SecondWindow({ kind, root }: { kind: WindowKind; root: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Same theme as the main window (kept by the built-in browser, common to both windows).
    let light = false;
    try { light = localStorage.getItem("typhive-theme") === "light"; } catch { /* storage unavailable */ }
    document.documentElement.dataset.theme = light ? "light" : "dark";
    void api.getSettings().then((s) => {
      const saved = s.prefs["uiLang"];
      const lang: UiLang = saved === "fr" || saved === "en" || saved === "de" ? saved : detectLang();
      startI18n(lang);
    }).catch(() => startI18n(detectLang())).finally(() => setReady(true));
  }, []);
  // "Hello" screen of index.html: removed here too (only the main window did it).
  useEffect(() => {
    if (ready) document.getElementById("splash")?.remove();
  }, [ready]);
  if (!ready) return null;
  return kind === "preview" ? <PreviewOnly root={root} /> : <Audience root={root} />;
}
