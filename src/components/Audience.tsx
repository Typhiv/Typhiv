// Slides window, to drag to the audience screen: the slide, its videos, the annotations and the laser, nothing else
// (no button, note or code). Everything is controlled from the presenter screen, in Typhiv; its keys work here too.
import { emit, listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { emptyLayer, onPage, type Layer } from "../lib/annotations";
import { around, fit, PageLoader } from "../lib/page-loader";
import { prepare, release, type Ready } from "../lib/page-prepare";
import { playerOp } from "../lib/players";
import { moveOf, NO_MOVE, showPage } from "../lib/transitions";
import { swipeDir } from "../lib/presenter-layout";
import { EV, type LaserMsg, type PresentMsg, type Screen } from "../lib/second-window";
import { presentKey, slidesOf } from "../lib/slides";
import { allSources, placedVideos } from "../lib/videos";
import { AnnotationLayer, DEFAULT_PEN } from "./AnnotationLayer";
import { usePages, useSize } from "./Presenter";
import { useTellVideos } from "./Presentation";
import { VideoLayer } from "./VideoLayer";
import { useVideoStatus } from "./VideoState";

/** Real size of the screen where the window is: dragged to another one, the pages are redrawn sharp there. */
const screenKey = () => !window.screen ? "" : `${window.screen.width}x${window.screen.height}@${window.devicePixelRatio}`;
const HINT_MS = 20_000;

export function Audience({ root }: { root: string }) {
  const pages = usePages(root);
  const [st, setSt] = useState<PresentMsg | null>(null);
  const [layer, setLayer] = useState<Layer>(emptyLayer);
  const [laser, setLaser] = useState<LaserMsg["at"]>(null);
  const [full, setFull] = useState(false);
  const [hint, setHint] = useState(true);
  const [where, setWhere] = useState(screenKey);
  const [, setTick] = useState(0);
  const [box, area] = useSize();
  const loader = useRef<PageLoader<Ready> | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const fullRef = useRef(full);
  fullRef.current = full;
  const toggle = async (want = !fullRef.current) => {
    fullRef.current = want; setFull(want); setHint(false);
    if (isTauri()) await getCurrentWindow().setFullscreen(want).catch(() => setFull(false));
  };
  useEffect(() => {
    const mine = <T extends { root: string }>(ev: string, f: (m: T) => void) => listen<T>(ev, (e) => { if (e.payload.root === root) f(e.payload); });
    const all = [
      mine<PresentMsg>(EV.present, (m) => m.on && setSt(m)),
      mine<{ root: string; layer: Layer }>(EV.layer, (m) => setLayer(m.layer)),
      mine<LaserMsg>(EV.laser, (m) => setLaser(m.at)),
      mine(EV.full, () => void toggle()),
    ];
    return () => { for (const o of all) void o.then((f) => f()).catch(() => {}); };
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const id = setTimeout(() => setHint(false), HINT_MS); return () => clearTimeout(id); }, []);
  useEffect(() => { setWhere(screenKey()); }, [area.w, area.h]);

  const all = pages ?? [], n = st?.n ?? all.length, i = st?.i ?? 0;
  const screen: Screen = st?.screen ?? "page";
  const go = (k: number) => void emit(EV.go, { root, i: Math.max(0, Math.min(k, n - 1)) }).catch(() => {});
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const a = presentKey(e.key);
      if (e.key === "F11" || (a === "quit" && fullRef.current)) void toggle();
      else if (a === "next") go(i + 1);
      else if (a === "prev") go(i - 1);
      else if (a === "first") go(0);
      else if (a === "last") go(n - 1);
      else if (a === "black" || a === "white") void emit(EV.screen, { root, screen: screen === a ? "page" : a }).catch(() => {});
      else if ((a === "play" || a === "mute") && !e.repeat && !e.ctrlKey && !e.metaKey) playerOp(a === "play" ? "toggle" : "mute");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // Neighbouring pages drawn in advance, at the size of this screen.
  useEffect(() => {
    const l = new PageLoader<Ready>(async (hash) => {
      const pg = pagesRef.current?.find((p) => p.hash === hash);
      return pg ? prepare(root, pg) : null;
    }, release, () => setTick((x) => x + 1));
    loader.current = l;
    return () => { l.close(); loader.current = null; };
  }, [root, where]);
  const hashes = all.map((p) => p.hash).join();
  useEffect(() => { loader.current?.want(around(i, all.length).map((k) => all[k]!.hash)); }, [root, where, i, hashes]); // eslint-disable-line react-hooks/exhaustive-deps
  const pg = all[i];
  const ready = pg && loader.current?.get(pg.hash);
  // The previous page stays displayed until the new one is ready: never an empty screen in front of the audience.
  const kept = useRef<Ready | null>(null), shownAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (ready && kept.current !== ready) { if (holder.current) showPage(holder.current, ready.canvas, st?.transitions ? moveOf(st.transitions, all, shownAt.current, i) : NO_MOVE); kept.current = ready; shownAt.current = i; }
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const video = useVideoStatus(root, allSources(all), !!st?.videos);
  useTellVideos(root, true);
  const f = pg && area.w > 0 ? fit(pg.width, pg.height, area.w, area.h) : null;
  return (
    <div ref={box} className={"fixed inset-0 select-none overflow-hidden bg-black" + (full ? " cursor-none" : "")} style={{ touchAction: "none" }} data-testid="audience"
      onDoubleClick={() => void toggle()}
      onPointerDown={(e) => { swipe.current = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY, t: Date.now() }; }}
      onPointerUp={(e) => {
        const s0 = swipe.current;
        swipe.current = null;
        const d = s0 && swipeDir(e.clientX - s0.x, e.clientY - s0.y, Date.now() - s0.t);
        if (d) go(i + d);
      }}>
      <div ref={holder} role="img" aria-label={`Page ${i + 1}`} className="absolute inset-0" />
      {f && pg && (
        <div className="pointer-events-none absolute" style={{ left: (area.w - f.w) / 2, top: (area.h - f.h) / 2, width: f.w, height: f.h }}>
          {st?.videos && !!pg.videos?.length && <VideoLayer root={root} placed={placedVideos(all, slidesOf(all), i)} k={f.w / pg.width} area={area} page={f} status={video.list} sites={video.sites} reload={video.reload} hidden={screen !== "page"} bare />}
          <AnnotationLayer root={root} page={i + 1} width={pg.width} height={pg.height} anns={onPage(layer, i + 1)} tool={null} pen={DEFAULT_PEN} laser={laser?.page === i + 1 ? [laser.x, laser.y] : null} />
        </div>
      )}
      {screen !== "page" && <div className={"absolute inset-0 z-10 " + (screen === "black" ? "bg-black" : "bg-white")} data-testid="present-screen" />}
      {hint && !full && <p className="pointer-events-none absolute inset-x-0 bottom-3 z-20 mx-auto w-fit max-w-[92%] rounded-lg bg-black/80 px-4 py-2 text-center text-[14px] text-white" data-testid="audience-hint">Glissez cette fenêtre vers l'écran du public, puis double-cliquez dessus : plein écran.</p>}
    </div>
  );
}
