import { enterFullscreen, leaveFullscreen, windowFullscreen } from "../lib/fullscreen";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { around, fit, PageLoader } from "../lib/page-loader";
import { clampPan, zoomAt, type Pan } from "../lib/zoom";
import { useStore, type Project } from "../store";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { announcePresent, openSecondWindow } from "../actions/windows";
import { EV } from "../lib/second-window";

/** Page prête : déjà dessinée à la taille de l'écran (l'afficher est immédiat), et son image nette pour le zoom. */
interface Ready { canvas: HTMLCanvasElement; url: string; own: boolean }

async function prepare(root: string, pg: Project["compile"]["pages"][number]): Promise<Ready | null> {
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

function release(r: Ready) {
  r.canvas.width = r.canvas.height = 0; // rend la mémoire tout de suite
  if (r.own && r.url.startsWith("blob:")) URL.revokeObjectURL(r.url);
}

/** Mode présentation : l'aperçu en plein écran, une page à la fois (flèches, espace, Échap pour quitter). */
export function Presentation() {
  const on = useStore((s) => s.presenting);
  const root = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  const pages = useStore((s) => (root ? s.projects[root]?.compile.pages : undefined));
  const [i, setI] = useState(0);
  const [, setTick] = useState(0);
  const loader = useRef<PageLoader<Ready> | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pan>({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const size = () => { const r = box.current?.getBoundingClientRect(); return { w: r?.width ?? innerWidth, h: r?.height ?? innerHeight }; };
  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const setZ = (next: number, cx?: number, cy?: number) => {
    const { w, h } = size();
    const r = zoomAt(zoom, pan, next, cx ?? w / 2, cy ?? h / 2, w, h);
    setZoom(r.zoom); setPan(r.pan);
  };
  const n = pages?.length ?? 0;
  const last = () => Math.max((pagesRef.current?.length ?? 0) - 1, 0);
  // Les raccourcis sont posés une fois ; ils passent par cette référence pour toujours voir le zoom courant.
  const zoomRef = useRef<(f: number) => void>(() => {});
  const zoomKey = (f: number) => zoomRef.current(f);
  const quit = () => { useStore.setState({ presenting: false }); void leaveFullscreen(); };
  // Écran du présentateur (autre fenêtre) : il voit la page montrée et peut en changer.
  useEffect(() => {
    if (root) announcePresent({ root, i, n, on });
  }, [root, i, n, on]);
  useEffect(() => {
    if (!on || !root || !isTauri()) return;
    const off = listen<{ root: string; i: number }>(EV.go, (e) => {
      if (e.payload.root !== root) return;
      setI(Math.max(0, Math.min(e.payload.i, last())));
      zoomKey(0);
    });
    return () => void off.then((f) => f()).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, root]);

  useEffect(() => {
    if (!on) return;
    setI(0); setZoom(1); setPan({ x: 0, y: 0 });
    void enterFullscreen(box.current);
    const key = (e: KeyboardEvent) => {
      const next = ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"], prev = ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"];
      if (e.key === "Escape") quit();
      else if (e.key === "+" || e.key === "=") zoomKey(1.25);
      else if (e.key === "-" || e.key === "_") zoomKey(0.8);
      else if (e.key === "0") zoomKey(0);
      else if (next.includes(e.key)) { setI((x) => Math.min(x + 1, last())); zoomKey(0); }
      else if (prev.includes(e.key)) { setI((x) => Math.max(x - 1, 0)); zoomKey(0); }
      else if (e.key === "Home") setI(0);
      else if (e.key === "End") setI(last());
      else if ((e.key === "p" || e.key === "P") && root) void openSecondWindow("presenter", root);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    // Sortie du plein écran de la page (Échap du navigateur) : fin de la présentation. Sous Linux, Échap est géré plus haut.
    const fs = () => { if (!windowFullscreen() && !document.fullscreenElement) useStore.setState({ presenting: false }); };
    window.addEventListener("keydown", key, true);
    document.addEventListener("fullscreenchange", fs);
    return () => { window.removeEventListener("keydown", key, true); document.removeEventListener("fullscreenchange", fs); if (windowFullscreen()) void leaveFullscreen(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);

  useEffect(() => {
    if (!on || !root) return;
    const l = new PageLoader<Ready>(async (hash) => {
      const pg = pagesRef.current?.find((p) => p.hash === hash);
      return pg ? prepare(root, pg) : null;
    }, release, () => setTick((t) => t + 1));
    loader.current = l;
    return () => { l.close(); loader.current = null; };
  }, [on, root]);
  // Seules les empreintes comptent : l'aperçu qui dessine une page derrière ne relance rien.
  const hashes = (pages ?? []).map((p) => p.hash).join();
  useEffect(() => {
    loader.current?.want(around(i, n).map((k) => pagesRef.current![k]!.hash));
  }, [on, root, i, n, hashes]);

  const pg = pages?.[i];
  const ready = pg && loader.current?.get(pg.hash);
  useLayoutEffect(() => {
    if (ready) holder.current?.replaceChildren(ready.canvas); else holder.current?.replaceChildren();
  }, [ready]);
  // Zoom : le dessin suit le geste sans attendre, l'image nette le remplace dès que le geste s'arrête.
  const [sharp, setSharp] = useState(false);
  useEffect(() => {
    setSharp(false);
    if (zoom <= 1) return;
    const id = setTimeout(() => setSharp(true), 150);
    return () => clearTimeout(id);
  }, [zoom, i]);
  const move = { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "center" };

  zoomRef.current = (f: number) => { if (f === 0) reset(); else setZ(zoom * f); };

  // Molette / pincement : écouteur natif non passif, sinon la fenêtre elle-même zoomerait avec Ctrl+molette.
  const wheelRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelRef.current = (e: WheelEvent) => {
    e.preventDefault();
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    if (e.ctrlKey || e.metaKey) { // pincement du pad ou Ctrl+molette
      setZ(zoom * Math.exp(-e.deltaY / 200), e.clientX - r.left, e.clientY - r.top);
    } else if (zoom > 1) { // deux doigts sur le pad : on se déplace dans la page zoomée
      setPan((p) => clampPan({ x: p.x - e.deltaX, y: p.y - e.deltaY }, zoom, r.width, r.height));
    } else if (Math.abs(e.deltaY) > 30) { // page entière : la molette tourne les pages
      setI((x) => (e.deltaY > 0 ? Math.min(x + 1, Math.max(n - 1, 0)) : Math.max(x - 1, 0)));
    }
  };
  useEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    const h = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, [on]);

  if (!on) return null;
  return (
    <div ref={box} className={"fixed inset-0 z-[100] select-none overflow-hidden bg-black " + (zoom > 1 ? "cursor-grab active:cursor-grabbing" : "")}
      onDoubleClick={() => (zoom > 1 ? reset() : setZ(2.5))}
      onPointerDown={(e) => { if (zoom > 1) { drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; const { w, h } = size(); if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true; setPan(clampPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }, zoom, w, h)); }}
      onPointerUp={() => { drag.current = null; }}
      onClick={(e) => { if (zoom > 1) return; const r = e.currentTarget.getBoundingClientRect(); setI((x) => e.clientX - r.left < r.width / 3 ? Math.max(x - 1, 0) : Math.min(x + 1, Math.max(n - 1, 0))); }}>
      {n === 0 ? <p className="grid h-full place-items-center text-neutral-400">Rien à présenter : le document n'est pas encore compilé.</p>
        : <>
          {/* Pas encore prête : l'image de l'aperçu, si elle existe, plutôt qu'un écran noir. */}
          {!ready && (pg?.url ? <img src={pg.url} alt={`Page ${i + 1}`} className="absolute inset-0 h-full w-full object-contain" style={move} draggable={false} />
            : <p className="grid h-full place-items-center text-neutral-500">Chargement…</p>)}
          <div ref={holder} role="img" aria-label={`Page ${i + 1}`} className="absolute inset-0" style={{ ...move, willChange: zoom > 1 ? "transform" : undefined }} />
          {ready && sharp && <img src={ready.url} onError={() => setSharp(false)} alt="" className="absolute inset-0 h-full w-full object-contain" style={move} draggable={false} />}
        </>}
      <div className="pointer-events-none absolute bottom-3 right-4 text-[12px] text-neutral-500" data-no-i18n>{n ? `${i + 1} / ${n}${zoom > 1 ? ` · ${Math.round(zoom * 100)} %` : ""}` : ""}</div>
      <div className="pointer-events-none absolute bottom-3 left-4 text-[12px] text-neutral-600">Ctrl+molette ou +/− : zoom · double-clic : zoom / page entière</div>
      <div className="absolute right-4 top-3 flex gap-2">
        {isTauri() && <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" title="Page suivante, chronomètre et heure, dans une autre fenêtre à poser sur votre écran"
          onClick={(e) => { e.stopPropagation(); if (root) void openSecondWindow("presenter", root); }}>Écran du présentateur (P)</button>}
        <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" onClick={(e) => { e.stopPropagation(); quit(); }}>Quitter (Échap)</button>
      </div>
    </div>
  );
}
