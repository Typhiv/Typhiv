// Full-screen presentation: one page at a time, keys, pointer, videos, annotations.
import { wheelTurns } from "../lib/click-pref";
import { enterFullscreen, leaveFullscreen, windowFullscreen } from "../lib/fullscreen";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { around, fit, PageLoader } from "../lib/page-loader";
import { clampPan, zoomAt, type Pan } from "../lib/zoom";
import { prepare, release, type Ready } from "../lib/page-prepare";
import { useStore } from "../store";
import { emit, listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { announcePresent, openSecondWindow, usePresenter } from "../actions/windows";
import { askKeepAnnotations, applyLayerOp, hasUnkept, keepAnnotations, startAnnotating, stopAnnotating, useAnnotations } from "../actions/annotations";
import { EV, pageInfos, sizeWatcher, type VideoOpMsg, type VideosMsg, type LaserMsg, type LayerOp, type Screen } from "../lib/second-window";
import { count, onPage, type Pt } from "../lib/annotations";
import { positionLabel, presentKey, slidesOf } from "../lib/slides";
import { swipeDir } from "../lib/presenter-layout";
import { moveOf, NO_MOVE, showPage, transitionsOf } from "../lib/transitions";
import { t } from "../i18n";
import { AnnotationLayer, writing, AnnotationToolbar, DEFAULT_PEN, type Pen, type Tool } from "./AnnotationLayer";
import { SlideGrid } from "./PageImage";
import { Presenter } from "./Presenter";
import { VideoLayer } from "./VideoLayer";
import { useVideoStatus, VideoCheck } from "./VideoState";
import { playerOp, shrinkVideo, usePlayers } from "../lib/players";
import { allSources, needsAttention, placedVideos, stateOf } from "../lib/videos";

/** Announces the slide's videos to the presenter (time, pause, sound) and carries out their orders: where the video really plays. */
export function useTellVideos(root: string | undefined, on: boolean) {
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
}

/** Presentation mode: the preview in full screen, one page at a time (arrows, space, Esc to leave). */
export function Presentation() {
  const on = useStore((s) => s.presenting);
  const root = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  const pages = useStore((s) => (root ? s.projects[root]?.compile.pages : undefined));
  /** Presenter screen: it takes the place of the slide here, the audience sees it in the separate window. */
  const bare = usePresenter((s) => !!root && s.root === root);
  const slidesOpen = usePresenter((s) => s.open);
  const bareRef = useRef(bare);
  bareRef.current = bare;
  const prefs = useStore((s) => s.settings.prefs);
  const transitions = useMemo(() => transitionsOf(prefs), [prefs]);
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
  /** Finger on the page (no zoom, no tool): a swipe left or right changes slide. */
  const swipe = useRef<{ x: number; y: number; t: number; done?: boolean } | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const size = () => { const r = box.current?.getBoundingClientRect(); return { w: r?.width ?? innerWidth, h: r?.height ?? innerHeight }; };
  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const setZ = (next: number, cx?: number, cy?: number) => {
    const { w, h } = size();
    const r = zoomAt(zoom, pan, next, cx ?? w / 2, cy ?? h / 2, w, h);
    setZoom(r.zoom); setPan(r.pan);
  };
  // Typhiv becomes a normal window again: one can grab the slides window and drag it to the other screen.
  useEffect(() => { if (bare) { setTools(false); setTool(null); setGrid(false); void leaveFullscreen(); } }, [bare]);
  // Videos: their state is read on entering; what is left to settle is shown before the first slide.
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
  // Shortcuts are set once; they go through this reference to always see the current zoom.
  const zoomRef = useRef<(f: number) => void>(() => {});
  const zoomKey = (f: number) => zoomRef.current(f);
  const quit = () => { useStore.setState({ presenting: false }); void leaveFullscreen(); };
  const op = (o: LayerOp) => { if (root) applyLayerOp(root, o); };
  // Presenter screen (other window): it sees the page shown and can change it.
  useEffect(() => {
      if (root) announcePresent({ root, i, n, on, screen, videos: checked === "done", transitions });
  }, [root, i, n, on, screen, checked, transitions]);
  // Annotations: the kept layer is loaded to be edited during the presentation.
  useEffect(() => {
    if (!on || !root) return;
    void startAnnotating(root);
    return () => {
      stopAnnotating(root);
      // Notes or annotations not kept: the question is asked when leaving (without an answer, it comes back when the project
      // closes).
      const s = useStore.getState();
      if (!s.presenting && s.panes.includes(root)) void askKeepAnnotations(root);
    };
  }, [on, root]);
  useTellVideos(root, on && !bare); // presenter open: the video plays in the other window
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
      if (bareRef.current) return; // the presenter screen has its own keys
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
      if (gridRef.current || checkRef.current === "ask") return; // the grid and the video list have their own keys
      if (writing()) return; // annotation writing window open: no shortcuts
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
      else if (a === "grid") { setGrid(true); }
      else if (a === "laser") setTool((x) => (x === "laser" ? null : "laser"));
      else if (a === "pen") { setTools(true); setTool((x) => (x === "stylo" ? null : "stylo")); }
      else if (a === "play" || a === "mute") { if (e.repeat || e.ctrlKey || e.metaKey || !playerOp(a === "play" ? "toggle" : "mute")) return; }
      else if ((e.key === "p" || e.key === "P") && root) void openSecondWindow("slides", root);
      else return;
      e.preventDefault(); e.stopPropagation();
    };
    // Leaving the page's full screen (browser's Esc): end of the presentation. On Linux, Esc is handled above.
    const fs = () => { if (!bareRef.current && !windowFullscreen() && !document.fullscreenElement) useStore.setState({ presenting: false }); };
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
  // Only fingerprints count: the preview drawing a page behind restarts nothing.
  const hashes = (pages ?? []).map((p) => p.hash).join();
  useEffect(() => {
    if (!bare) loader.current?.want(around(i, n).map((k) => pagesRef.current![k]!.hash));
  }, [on, root, i, n, hashes, bare]);

  const pg = pages?.[i];
  const ready = pg && loader.current?.get(pg.hash);
  const shownAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (holder.current) showPage(holder.current, ready ? ready.canvas : null, pages && zoom <= 1 ? moveOf(transitions, pages, shownAt.current, i) : NO_MOVE);
    shownAt.current = ready ? i : null;
  }, [ready]);
  // Zoom: the drawing follows the gesture without waiting, the sharp image replaces it as soon as the gesture
  // stops.
  const [sharp, setSharp] = useState(false);
  useEffect(() => {
    setSharp(false);
    if (zoom <= 1) return;
    const id = setTimeout(() => setSharp(true), 150);
    return () => clearTimeout(id);
  }, [zoom, i]);
  const move = { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "center" };

  zoomRef.current = (f: number) => { if (f === 0) reset(); else setZ(zoom * f); };

  // Wheel / pinch: native non-passive listener, otherwise the window itself would zoom with Ctrl+wheel.
  const wheelRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelRef.current = (e: WheelEvent) => {
    e.preventDefault();
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    if (e.ctrlKey || e.metaKey) { // touchpad pinch or Ctrl+wheel
      setZ(zoom * Math.exp(-e.deltaY / 200), e.clientX - r.left, e.clientY - r.top);
    } else if (zoom > 1) { // two fingers on the touchpad: moving around in the zoomed page
      setPan((p) => clampPan({ x: p.x - e.deltaX, y: p.y - e.deltaY }, zoom, r.width, r.height));
    } else if (Math.abs(e.deltaY) > 30 && wheelTurns(useStore.getState().settings.prefs)) { // whole page: the wheel turns the pages (setting)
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
  if (bare && root) return (
    <div className="fixed inset-0 z-[100] bg-black" data-testid="presenter-here">
      <Presenter root={root} closed={!slidesOpen} onReopen={() => void openSecondWindow("slides", root)} />
      {checked === "ask" && video.list && <VideoCheck root={root} list={Object.values(video.list)} sites={video.sites} reload={video.reload} onStart={() => setChecked("done")} onQuit={quit} />}
    </div>
  );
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
          {/* Not ready yet: the preview's image, if it exists, rather than a black screen. */}
          {!ready && (pg?.url ? <img src={pg.url} alt={`Page ${i + 1}`} className="absolute inset-0 h-full w-full object-contain" style={move} draggable={false} />
            : <p className="grid h-full place-items-center text-neutral-500">Chargement…</p>)}
          <div ref={holder} role="img" aria-label={`Page ${i + 1}`} className="absolute inset-0" style={{ ...move, willChange: zoom > 1 ? "transform" : undefined }} />
          {ready && sharp && <img src={ready.url} onError={() => setSharp(false)} alt="" className="absolute inset-0 h-full w-full object-contain" style={move} draggable={false} />}
          {pg && root && area.w > 0 && checked === "done" && !!pg.videos?.length && (() => {
            const f = fit(pg.width, pg.height, area.w, area.h);
            return (
              <div className="pointer-events-none absolute inset-0" style={move}>
                <div className="absolute" style={{ left: (area.w - f.w) / 2, top: (area.h - f.h) / 2, width: f.w, height: f.h }}>
                  <VideoLayer root={root} placed={placedVideos(pages ?? [], slides, i)} k={f.w / pg.width} area={area} page={f} status={video.list} sites={video.sites} reload={video.reload} hidden={screen !== "page"} bare={false} />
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
      <div className="pointer-events-none absolute bottom-3 right-4 z-20 text-[12px] text-neutral-500" data-no-i18n>{n ? `${positionLabel(slides, i)}${zoom > 1 ? ` · ${Math.round(zoom * 100)} %` : ""}` : ""}</div>
      {!tools && <div className="pointer-events-none absolute bottom-3 left-4 z-20 text-[12px] text-neutral-600">{pg?.videos?.length ? t("K : lancer ou arrêter la vidéo · M : son · B : écran noir") : t("G : toutes les diapositives · B : écran noir · L : laser · D : dessiner · Ctrl+molette : zoom")}</div>}
      {tools && (
        <div className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
          <AnnotationToolbar tool={tool} setTool={setTool} pen={pen} setPen={setPen} onClear={() => op({ kind: "clear", page: i + 1 })}
            onKeep={root ? () => void keepAnnotations(root) : undefined} unkept={root && hasUnkept(root) && layer ? count(layer) : 0} />
        </div>
      )}
      {checked === "ask" && root && video.list && <VideoCheck root={root} list={Object.values(video.list)} sites={video.sites} reload={video.reload} onStart={() => setChecked("done")} onQuit={quit} />}
      {grid && root && pages && <SlideGrid root={root} pages={pageInfos(pages)} slides={slides} current={i} onPick={(k) => { setI(k); setGrid(false); zoomKey(0); }} onClose={() => setGrid(false)} />}
      <div className="absolute right-4 top-3 z-20 flex gap-2" data-testid="present-buttons">
        <button className={"rounded px-2 py-1 text-[12px] " + (tools ? "bg-white text-black" : "bg-neutral-800/70 text-neutral-300 hover:bg-neutral-700")} title="Stylo, flèches, cadres, étiquettes, laser (D)"
          onClick={(e) => { e.stopPropagation(); setTools((x) => !x); if (tools) setTool(null); }}>✏️ Annoter</button>
        <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" title="Toutes les diapositives (G)" onClick={(e) => { e.stopPropagation(); setGrid(true); }}>▦</button>
        {isTauri() && <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" title="Vos notes, la page suivante et le temps restent ici ; les diapositives vont dans une fenêtre à glisser vers l'écran du public"
          onClick={(e) => { e.stopPropagation(); if (root) void openSecondWindow("slides", root); }}>Écran du présentateur (P)</button>}
        <button className="rounded bg-neutral-800/70 px-2 py-1 text-[12px] text-neutral-300 hover:bg-neutral-700" onClick={(e) => { e.stopPropagation(); quit(); }}>Quitter (Échap)</button>
      </div>
    </div>
  );
}
