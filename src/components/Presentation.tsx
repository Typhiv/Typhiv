import { wheelTurns } from "../lib/click-pref";
import { enterFullscreen, leaveFullscreen, windowFullscreen } from "../lib/fullscreen";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { around, fit, PageLoader } from "../lib/page-loader";
import { clampPan, zoomAt, type Pan } from "../lib/zoom";
import { useStore, type Project } from "../store";
import { emit, listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { announcePresent, openSecondWindow, usePresenter } from "../actions/windows";
import { askKeepAnnotations, applyLayerOp, hasUnkept, keepAnnotations, startAnnotating, stopAnnotating, useAnnotations } from "../actions/annotations";
import { EV, pageInfos, sizeWatcher, type VideoOpMsg, type VideosMsg, type LaserMsg, type LayerOp, type Screen } from "../lib/second-window";
import { count, onPage, type Pt } from "../lib/annotations";
import { positionLabel, presentKey, slidesOf } from "../lib/slides";
import { swipeDir } from "../lib/presenter-layout";
import { t } from "../i18n";
import { AnnotationLayer, writing, AnnotationToolbar, DEFAULT_PEN, type Pen, type Tool } from "./AnnotationLayer";
import { SlideGrid } from "./PageImage";
import { VideoLayer } from "./VideoLayer";
import { useVideoStatus, VideoCheck } from "./VideoState";
import { playerOp, shrinkVideo, usePlayers } from "../lib/players";
import { allSources, needsAttention, placedVideos, stateOf } from "../lib/videos";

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
  /** L'écran du présentateur est ouvert : toutes les commandes y sont, le public ne voit que la diapositive. */
  const bare = usePresenter((s) => !!root && s.root === root);
  const bareRef = useRef(bare);
  bareRef.current = bare;
  const [i, setI] = useState(0);
  const [, setTick] = useState(0);
  const loader = useRef<PageLoader<Ready> | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pan>({ x: 0, y: 0 });
  const [screen, setScreen] = useState<Screen>("page");
  const [grid, setGrid] = useState(false);
  const [tools, setTools] = useState(false);
  const [tool, setTool] = useState<Tool | null>(null);
  const [pen, setPen] = useState<Pen>(() => ({ ...DEFAULT_PEN, label: t(DEFAULT_PEN.label) }));
  const [remoteLaser, setRemoteLaser] = useState<{ page: number; x: number; y: number } | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [areaRef] = useState(() => sizeWatcher(setArea));
  const held = useAnnotations((s) => (root ? s.held[root] : undefined));
  const layer = held?.layer;
  const toolRef = useRef<Tool | null>(null);
  toolRef.current = tool;
  const gridRef = useRef(false);
  gridRef.current = grid;
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  /** Doigt posé sur la page (pas de zoom, pas d'outil) : un glissement vers la gauche ou la droite change de diapositive. */
  const swipe = useRef<{ x: number; y: number; t: number; done?: boolean } | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const size = () => { const r = box.current?.getBoundingClientRect(); return { w: r?.width ?? innerWidth, h: r?.height ?? innerHeight }; };
  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const setZ = (next: number, cx?: number, cy?: number) => {
    const { w, h } = size();
    const r = zoomAt(zoom, pan, next, cx ?? w / 2, cy ?? h / 2, w, h);
    setZoom(r.zoom); setPan(r.pan);
  };
  useEffect(() => { if (bare) { setTools(false); setTool(null); setGrid(false); } }, [bare]);
  // Vidéos : leur état est lu en entrant ; ce qui reste à régler est montré avant la première diapositive.
  const video = useVideoStatus(root, allSources(pages ?? []), on);
  const [checked, setChecked] = useState<"wait" | "ask" | "done">("wait");
  const checkRef = useRef(checked);
  checkRef.current = checked;
  useEffect(() => { if (!on) setChecked("wait"); }, [on]);
  useEffect(() => {
    if (!on || checked !== "wait" || !video.list) return;
    setChecked(Object.values(video.list).some((s) => needsAttention(stateOf(s, video.sites))) ? "ask" : "done");
  }, [on, checked, video.list, video.sites]);
  const n = pages?.length ?? 0;
  const slides = slidesOf(pages ?? []);
  const last = () => Math.max((pagesRef.current?.length ?? 0) - 1, 0);
  // Les raccourcis sont posés une fois ; ils passent par cette référence pour toujours voir le zoom courant.
  const zoomRef = useRef<(f: number) => void>(() => {});
  const zoomKey = (f: number) => zoomRef.current(f);
  const quit = () => { useStore.setState({ presenting: false }); void leaveFullscreen(); };
  const op = (o: LayerOp) => { if (root) applyLayerOp(root, o); };
  // Écran du présentateur (autre fenêtre) : il voit la page montrée et peut en changer.
  useEffect(() => {
      if (root) announcePresent({ root, i, n, on, screen });
  }, [root, i, n, on, screen]);
  // Annotations : le calque gardé est chargé pour être retouché pendant la présentation.
  useEffect(() => {
    if (!on || !root) return;
    void startAnnotating(root);
    return () => {
      stopAnnotating(root);
      // Notes ou annotations pas gardées : la question est posée en quittant (sans réponse, elle revient à la fermeture du projet).
      const s = useStore.getState();
      if (!s.presenting && s.panes.includes(root)) void askKeepAnnotations(root);
    };
  }, [on, root]);
  // L'écran du présentateur voit les vidéos de la diapositive (temps, pause, son) et les commande.
  useEffect(() => {
    if (!on || !root || !isTauri()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tell = () => { timer = undefined; void emit(EV.videos, { root, videos: usePlayers.getState().list.map((x) => x.state) } satisfies VideosMsg).catch(() => {}); };
    const soon = () => { timer ??= setTimeout(tell, 150); };
    const off = usePlayers.subscribe(soon);
    const ops = listen<VideoOpMsg>(EV.videoOp, (e) => { if (e.payload.root === root) playerOp(e.payload.op, e.payload.key); });
    const hello = listen<{ root: string }>(EV.hello, (e) => { if (e.payload.root === root) soon(); });
    return () => { off(); clearTimeout(timer); void emit(EV.videos, { root, videos: [] } satisfies VideosMsg).catch(() => {}); for (const o of [ops, hello]) void o.then((f) => f()).catch(() => {}); };
  }, [on, root]);
  useEffect(() => {
    if (!on || !root || !isTauri()) return;
    const off = listen<{ root: string; i: number }>(EV.go, (e) => {
      if (e.payload.root !== root) return;
      setI(Math.max(0, Math.min(e.payload.i, last())));
      zoomKey(0);
    });
    const off2 = listen<LaserMsg>(EV.laser, (e) => { if (e.payload.root === root) setRemoteLaser(e.payload.at); });
    const off3 = listen<{ root: string; screen: Screen }>(EV.screen, (e) => { if (e.payload.root === root) setScreen(e.payload.screen); });
    const off4 = listen<{ root: string }>(EV.quit, (e) => { if (e.payload.root === root) quit(); });
    return () => { for (const o of [off, off2, off3, off4]) void o.then((f) => f()).catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, root]);

  useEffect(() => {
    if (!on) return;
    setI(0); setZoom(1); setPan({ x: 0, y: 0 }); setScreen("page"); setGrid(false); setTool(null); setTools(false);
    void enterFullscreen(box.current);
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
      if (gridRef.current || checkRef.current === "ask") return; // la grille et la liste des vidéos ont leurs propres touches
      if (writing()) return; // fenêtre d’écriture d’une annotation ouverte : pas de raccourcis
      const a = presentKey(e.key);
      if (a === "quit") { if (toolRef.current) setTool(null); else if (!shrinkVideo()) quit(); }
      else if (e.key === "+" || e.key === "=") zoomKey(1.25);
      else if (e.key === "-" || e.key === "_") zoomKey(0.8);
      else if (e.key === "0") zoomKey(0);
      else if (a === "next") { setI((x) => Math.min(x + 1, last())); zoomKey(0); setScreen("page"); }
      else if (a === "prev") { setI((x) => Math.max(x - 1, 0)); zoomKey(0); setScreen("page"); }
      else if (a === "first") setI(0);
      else if (a === "last") setI(last());
      else if (a === "black") setScreen((x) => (x === "black" ? "page" : "black"));
      else if (a === "white") setScreen((x) => (x === "white" ? "page" : "white"));
      else if (a === "grid") { if (bareRef.current) return; setGrid(true); }
      else if (a === "laser") setTool((x) => (x === "laser" ? null : "laser"));
      else if (a === "pen") { if (!bareRef.current) setTools(true); setTool((x) => (x === "stylo" ? null : "stylo")); }
      else if (a === "play" || a === "mute") { if (e.repeat || e.ctrlKey || e.metaKey || !playerOp(a === "play" ? "toggle" : "mute")) return; }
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
    } else if (Math.abs(e.deltaY) > 30 && wheelTurns(useStore.getState().settings.prefs)) { // page entière : la molette tourne les pages (réglage)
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
    <div ref={(el) => { box.current = el; areaRef(el); }} className={"fixed inset-0 z-[100] select-none overflow-hidden bg-black " + (zoom > 1 ? "cursor-grab active:cursor-grabbing" : "")} style={{ touchAction: "none" }}
      onDoubleClick={() => (zoom > 1 ? reset() : setZ(2.5))}
      onPointerDown={(e) => { swipe.current = zoom <= 1 && !tool && e.pointerType !== "mouse" ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; if (zoom > 1) { drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; const { w, h } = size(); if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true; setPan(clampPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }, zoom, w, h)); }}
      onPointerUp={(e) => {
        drag.current = null;
        const s0 = swipe.current;
        if (!s0) return;
        const d = swipeDir(e.clientX - s0.x, e.clientY - s0.y, Date.now() - s0.t);
        if (d) { s0.done = true; setI((x) => Math.min(Math.max(x + d, 0), Math.max(n - 1, 0))); } else swipe.current = null;
      }}
      onClick={(e) => { if (swipe.current?.done) { swipe.current = null; return; } if (zoom > 1 || tool) return; const r = e.currentTarget.getBoundingClientRect(); setI((x) => e.clientX - r.left < r.width / 3 ? Math.max(x - 1, 0) : Math.min(x + 1, Math.max(n - 1, 0))); }}>
      {n === 0 ? <p className="grid h-full place-items-center text-neutral-400">Rien à présenter : le document n'est pas encore compilé.</p>
        : <>
          {/* Pas encore prête : l'image de l'aperçu, si elle existe, plutôt qu'un écran noir. */}
          {!ready && (pg?.url ? <img src={pg.url} alt={`Page ${i + 1}`} className="absolute inset-0 h-full w-full object-contain" style={move} draggable={false} />
            : <p className="grid h-full place-items-center text-neutral-500">Chargement…</p>)}
          <div ref={holder} role="img" aria-label={`Page ${i + 1}`} className="absolute inset-0" style={{ ...move, willChange: zoom > 1 ? "transform" : undefined }} />
          {ready && sharp && <img src={ready.url} onError={() => setSharp(false)} alt="" className="absolute inset-0 h-full w-full object-contain" style={move} draggable={false} />}
          {pg && root && area.w > 0 && checked === "done" && !!pg.videos?.length && (() => {
            const f = fit(pg.width, pg.height, area.w, area.h);
            return (
              <div className="pointer-events-none absolute inset-0" style={move}>
                <div className="absolute" style={{ left: (area.w - f.w) / 2, top: (area.h - f.h) / 2, width: f.w, height: f.h }}>
                  <VideoLayer root={root} placed={placedVideos(pages ?? [], slides, i)} k={f.w / pg.width} area={area} page={f} status={video.list} sites={video.sites} reload={video.reload} hidden={screen !== "page"} bare={bare} />
                </div>
              </div>
            );
          })()}
          {pg && root && area.w > 0 && (() => {
            const f = fit(pg.width, pg.height, area.w, area.h);
            const laser: Pt | null = remoteLaser && remoteLaser.page === i + 1 ? [remoteLaser.x, remoteLaser.y] : null;
            return (
              <div className="pointer-events-none absolute inset-0" style={move}>
                <div className="pointer-events-auto absolute" style={{ left: (area.w - f.w) / 2, top: (area.h - f.h) / 2, width: f.w, height: f.h, pointerEvents: tool ? "auto" : "none" }}>
                  <AnnotationLayer root={root} page={i + 1} width={pg.width} height={pg.height} anns={layer ? onPage(layer, i + 1) : []} tool={tool} pen={pen} onOp={op} laser={laser} />
                </div>
              </div>
            );
          })()}
        </>}
      {screen !== "page" && <div className={"absolute inset-0 z-10 " + (screen === "black" ? "bg-black" : "bg-white")} data-testid="present-screen" onClick={(e) => { e.stopPropagation(); setScreen("page"); }} />}
      {!bare && <div className="pointer-events-none absolute bottom-3 right-4 z-20 text-[12px] text-neutral-500" data-no-i18n>{n ? `${positionLabel(slides, i)}${zoom > 1 ? ` · ${Math.round(zoom * 100)} %` : ""}` : ""}</div>}
      {!tools && !bare && <div className="pointer-events-none absolute bottom-3 left-4 z-20 text-[12px] text-neutral-600">{pg?.videos?.length ? t("K : lancer ou arrêter la vidéo · M : son · B : écran noir") : t("G : toutes les diapositives · B : écran noir · L : laser · D : dessiner · Ctrl+molette : zoom")}</div>}
      {tools && (
        <div className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
          <AnnotationToolbar tool={tool} setTool={setTool} pen={pen} setPen={setPen} onClear={() => op({ kind: "clear", page: i + 1 })}
            onKeep={root ? () => void keepAnnotations(root) : undefined} unkept={root && hasUnkept(root) && layer ? count(layer) : 0} />
        </div>
      )}
      {checked === "ask" && root && video.list && <VideoCheck root={root} list={Object.values(video.list)} sites={video.sites} reload={video.reload} onStart={() => setChecked("done")} onQuit={quit} />}
      {grid && root && pages && <SlideGrid root={root} pages={pageInfos(pages)} slides={slides} current={i} onPick={(k) => { setI(k); setGrid(false); zoomKey(0); }} onClose={() => setGrid(false)} />}
      {!bare && <div className="absolute right-4 top-3 z-20 flex gap-2" data-testid="present-buttons">
        <button className={"rounded px-2 py-1 text-[12px] " + (tools ? "bg-white text-black" : "bg-neutral-800/70 text-neutral-300 hover:bg-neutral-700")} title="Stylo, flèches, cadres, étiquettes, laser (D)"
          onClick={(e) => { e.stopPropagation(); setTools((x) => !x); if (tools) setTool(null); }}>✏️ Annoter</button>
        <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" title="Toutes les diapositives (G)" onClick={(e) => { e.stopPropagation(); setGrid(true); }}>▦</button>
        {isTauri() && <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" title="Page suivante, chronomètre et heure, dans une autre fenêtre à poser sur votre écran"
          onClick={(e) => { e.stopPropagation(); if (root) void openSecondWindow("presenter", root); }}>Écran du présentateur (P)</button>}
        <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" onClick={(e) => { e.stopPropagation(); quit(); }}>Quitter (Échap)</button>
      </div>}
    </div>
  );
}
