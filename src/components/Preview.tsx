// The preview: pages drawn when visible, zoom, click towards the code.
import { currentLang, t } from "../i18n";
import { isGreedy, translateDiag } from "../lib/typst-errors";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { previewPages, shownPage, STEPS_HINT } from "../lib/slides";
import { looksLikeSlides } from "../lib/export-memory";
import { enterOf, transitionsOf } from "../lib/transitions";
import { TransitionSign } from "./TransitionSign";
import { isLayerFile } from "../lib/annotations";
import { directClick } from "../lib/click-pref";
import { compileAgain, ensurePage, followJump, openFile, setLayerHidden, setNear, useLayerHidden } from "../actions";
import { previews } from "../lib/bridge";
import { useStore, type Project } from "../store";
import { Loupe, useLoupe } from "./Loupe";
import { cx } from "./ui";
import { keepUnder, scalePreviewZoom, zoomKey } from "../lib/zoom";
import { duration } from "../lib/duration";
import { useCalmBusy } from "../lib/calm-busy";
import { attachPinch } from "../lib/pinch";

/** Requests the drawing of the page when it gets near the screen, and reports when it moves away (to release memory). */
function useVisible(root: string, hash: string, needs: boolean, px: number, scroller: React.RefObject<HTMLDivElement | null>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          setNear(root, hash, e.isIntersecting);
          if (e.isIntersecting && needs) void ensurePage(root, hash, px);
        }
      },
      { root: scroller.current, rootMargin: "1200px 0px" },
    );
    io.observe(el);
    return () => { io.disconnect(); setNear(root, hash, false); };
  }, [root, hash, needs, px, scroller]);
  return ref;
}

function PageView({ root, pg, n, w, h, ok, px, scroller, children, onClick }: {
  root: string; n: number; pg: Project["compile"]["pages"][number]; w: number; h: number; ok: boolean; px: number;
  scroller: React.RefObject<HTMLDivElement | null>; children: React.ReactNode;
  onClick: (e: React.MouseEvent<HTMLImageElement>) => void;
}) {
  const needs = !pg.url || (pg.kind === "png" && pg.px !== px);
  const ref = useVisible(root, pg.hash, needs, px, scroller);
  // Anti-flicker: the old image stays displayed until the new one is fully loaded.
  const [shown, setShown] = useState(pg.url);
  useEffect(() => {
    if (!pg.url || pg.url === shown) return;
    let alive = true;
    const im = new Image();
    im.onload = im.onerror = () => { if (alive) setShown(pg.url); };
    im.src = pg.url;
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pg.url]);
  return (
    <div ref={ref} data-page={pg.index} className="preview-page relative shrink-0" style={{ width: w, height: h, opacity: ok ? 1 : 0.6 }}>
      {shown ? (
        <img src={shown} alt={`Page ${n}`} width={w} height={h} draggable={false} className="cursor-pointer select-none" onClick={onClick} />
      ) : (
        <div className="grid h-full w-full place-items-center bg-white text-[11px] text-neutral-400">Page {n}</div>
      )}
      {children}
    </div>
  );
}

export function Preview({ root, project }: { root: string; project: Project }) {
  const box = useRef<HTMLDivElement>(null);
  const loupe = useLoupe(box);
  const [width, setWidth] = useState(600);
  const [zoom, setZoom] = useState(100);
  // Two-finger zoom / Ctrl + wheel: the point under the fingers stays in place (scrolling corrected after rendering).
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const anchor = useRef<{ x: number; y: number; k: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const zoomAround = (f: number, cx0: number, cy0: number) => {
      const z = zoomRef.current, next = scalePreviewZoom(z, f);
      if (next === z) return;
      const r = el.getBoundingClientRect();
      const prev = anchor.current;
      anchor.current = { x: cx0 - r.left, y: cy0 - r.top, k: (prev?.k ?? 1) * (next / z) };
      zoomRef.current = next;
      setZoom(next);
    };
    const detach = attachPinch(el, zoomAround, (m) => void api.logEvent("INFO", `aperçu — ${m}`));
    // Keyboard: Ctrl + "+" / "-" / 0 acts on the preview when the mouse is over it (before the editor, even if it has the
    // cursor).
    let mouse: { x: number; y: number } | null = null;
    const onMove = (e: PointerEvent) => { mouse = { x: e.clientX, y: e.clientY }; };
    const onLeave = () => { mouse = null; };
    const onKey = (e: KeyboardEvent) => {
      const k = mouse && zoomKey(e);
      if (!k || !mouse || useStore.getState().modal) return;
      e.preventDefault();
      e.stopPropagation();
      if (k === "reset") { zoomRef.current = 100; setZoom(100); return; }
      zoomAround(k === "in" ? 1.1 : 1 / 1.1, mouse.x, mouse.y);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    window.addEventListener("keydown", onKey, true);
    return () => {
      detach();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  useLayoutEffect(() => {
    const el = box.current, a = anchor.current;
    anchor.current = null;
    if (!el || !a) return;
    el.scrollLeft = keepUnder(el.scrollLeft, a.x, a.k);
    el.scrollTop = keepUnder(el.scrollTop, a.y, a.k);
  }, [zoom]);
  const [flash, setFlash] = useState<{ page: number; x: number; y: number; key: number } | null>(null);
  const hits = useStore((s) => s.previewHits);
  const { pages: every, diagnostics, ok, done, busy } = project.compile;
  const pages = previewPages(every);
  const prefs = useStore((s) => s.settings.prefs), wanted = transitionsOf(prefs), slides = looksLikeSlides(every);
  const everyRef = useRef(every);
  everyRef.current = every;
  const calm = useCalmBusy(busy);
  // "Layer" button: only if the project has a kept annotation layer.
  const hasLayer = project.tree.some((e) => isLayerFile(e.path));
  const layerHidden = useLayerHidden((s) => !!s[project.root]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Rounded width, and changes under 2 px ignored: avoids any layout loop.
    const measure = () => setWidth((w) => (Math.abs(w - el.clientWidth) < 2 ? w : el.clientWidth));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);

  const maxW = Math.max(1, ...pages.map((p) => p.width));
  const scale = ((width - 40) / maxW) * (zoom / 100);

  useEffect(() => {
    previews[root] = {
      page() {
        const b = box.current;
        if (!b) return 1;
        // The page occupying the middle of the preview.
        const mid = b.scrollTop + b.clientHeight / 2;
        const el = [...b.querySelectorAll<HTMLElement>("[data-page]")].find((x) => x.offsetTop + x.offsetHeight >= mid);
        return Number(el?.dataset["page"] ?? 0) + 1;
      },
      scrollTo(page, _x, y) {
        const el = box.current?.querySelector<HTMLElement>(`[data-page="${shownPage(everyRef.current, page) - 1}"]`);
        if (el && box.current) box.current.scrollTo({ top: el.offsetTop + y * scale - box.current.clientHeight / 3, behavior: "smooth" });
      },
      reveal(page, _x, y) {
        const el = box.current?.querySelector<HTMLElement>(`[data-page="${shownPage(everyRef.current, page) - 1}"]`);
        const b = box.current;
        if (!el || !b) return;
        const top = el.offsetTop + y * scale;
        if (top > b.scrollTop + 40 && top < b.scrollTop + b.clientHeight - 60) return; // already in view
        b.scrollTo({ top: top - b.clientHeight / 3, behavior: "smooth" });
      },
      flash(page, x, y) {
        setFlash({ page: shownPage(everyRef.current, page), x, y, key: Date.now() });
        setTimeout(() => setFlash(null), 1700);
      },
    };
    return () => { delete previews[root]; };
  }, [root, scale]);

  // When the selected result changes in the search, we scroll to it
  useEffect(() => {
    if (hits.root !== root || !hits.hits.length) return;
    const h = hits.hits[hits.index];
    if (h) previews[root]?.scrollTo(h.page, h.x, h.y);
  }, [hits, root]);

  const errors = diagnostics.filter((d) => d.severity === "error");
  const greedy = errors.find((d) => isGreedy(d.message));
  // Damaged annotation layer: the engine left it aside (LAYER_IGNORED, engine.rs); warn without blocking.
  const layerBroken = diagnostics.find((d) => d.severity === "warning" && d.message.startsWith("annotations ignored: "));

  const onClick = async (e: React.MouseEvent<HTMLImageElement>, index: number, pw: number, ph: number) => {
    if (loupe.swallow()) return;
    const r = e.currentTarget.getBoundingClientRect();
    const t = await api.previewClick(root, index + 1, ((e.clientX - r.left) / r.width) * pw, ((e.clientY - r.top) / r.height) * ph, directClick(e.altKey, useStore.getState().settings.prefs)).catch(() => null);
    if (t) await followJump(root, t);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--preview-bg)]">
      {loupe.view && <Loupe view={loupe.view} />}
      <div className="flex items-center justify-between border-b border-line bg-pane px-3 py-1.5 text-[12px]">
        <span className="min-w-0 truncate text-dim" title={pages.length < every.length ? STEPS_HINT : undefined}>Aperçu · {t(pages.length > 1 ? "{n} pages" : "{n} page", { n: pages.length })} · clic : code · appui long : loupe</span>
        <span className="flex shrink-0 items-center gap-2">
          {hasLayer && (
            <button className={cx("whitespace-nowrap rounded px-1.5 py-0.5 text-[11px]", layerHidden ? "text-dim hover:text-fg" : "bg-acc/15 text-acc")} data-testid="layer-toggle" aria-pressed={!layerHidden}
              title={layerHidden ? "Montrer le calque d’annotations dans l’aperçu" : "Cacher le calque d’annotations dans l’aperçu (il reste dans le projet et dans le PDF exporté)"}
              onClick={() => setLayerHidden(project.root, !layerHidden)}>{layerHidden ? "✏️ Calque caché" : "✏️ Calque"}</button>
          )}
          <button className="text-dim hover:text-fg" onClick={() => setZoom(Math.max(40, Math.round(zoom) - 10))} aria-label="Dézoomer">−</button>
          <button className="w-10 text-center text-[11px] tabular-nums text-dim hover:text-fg" onClick={() => setZoom(100)} title="Ajuster à la largeur. Pour zoomer : souris sur l'aperçu puis Ctrl + « + » / Ctrl + « - » (Ctrl + 0 : taille normale), ou Ctrl + molette">{Math.round(zoom)}%</button>
          <button className="text-dim hover:text-fg" onClick={() => setZoom(Math.min(250, Math.round(zoom) + 10))} aria-label="Zoomer">+</button>
          <span className={cx("inline-block w-28 truncate whitespace-nowrap text-right tabular-nums", errors.length ? "text-bad" : calm ? "text-warn" : "text-ok")}>
            {errors.length ? `✕ ${errors.length} erreur${errors.length > 1 ? "s" : ""}` : calm ? "Compilation…" : done ? `✓ ${duration(project.compile.waited)}` : ""}
          </span>
        </span>
      </div>
      {ok && layerBroken && (
        <button className="mx-3 mt-2 shrink-0 rounded border border-warn/50 bg-warn/10 px-3 py-1.5 text-left text-[12px] text-warn" data-testid="layer-ignored"
          title="Ouvrir le fichier en cause" onClick={() => { if (layerBroken.file) void openFile(root, layerBroken.file); }}>
          ⚠ Vos annotations ont un problème : le document est montré et exporté sans elles.
        </button>
      )}
      {!ok && greedy && (
        <div className="flex shrink-0 items-center gap-3 border-b border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad" role="alert" data-testid="greedy">
          <span className="min-w-0 flex-1">{translateDiag(greedy.message, currentLang()).text}.</span>
          <button className="shrink-0 rounded border border-bad/50 px-2 py-1 hover:bg-bad/15" data-testid="greedy-retry" title="Recompiler sans rien changer au texte (par exemple si vous avez corrigé un fichier de données)" onClick={() => void compileAgain(root)}>Réessayer</button>
        </div>
      )}
      {!ok && !greedy && pages.length > 0 && (
        <div className="bg-bad/15 px-3 py-1.5 text-[11px] text-bad">Compilation échouée : dernier rendu valide affiché. Voir les erreurs soulignées dans le code.</div>
      )}
      <div ref={box} className="min-h-0 flex-1 overflow-auto p-5" style={{ scrollbarGutter: "stable", touchAction: "pan-x pan-y" }}>
        {pages.length === 0 && (
          <div className="mx-auto mt-16 max-w-sm text-center text-dim">
            {errors.length ? (
              <>
                <div className="text-bad">{translateDiag(errors[0].message, currentLang()).text}</div>
                <div className="mt-1 text-[11px]">{errors[0].file ?? ""}{errors[0].file ? `:${errors[0].line}` : ""}</div>
              </>
            ) : done ? "Le document est vide." : "Choisissez un fichier principal (★ dans la liste des fichiers) ou ouvrez un fichier .typ."}
          </div>
        )}
        <div className="flex w-max min-w-full flex-col items-center gap-4">
          {pages.map((pg, k) => {
            const w = pg.width * scale, h = pg.height * scale;
            const effect = slides ? enterOf(wanted, pg) : "none";
            // The sign sits in the space between two pages, which stays the same (hence the negative margins).
            return (
              <Fragment key={pg.index}>
              {effect !== "none" && k > 0 && <TransitionSign effect={effect} className="-my-4" />}
              <PageView root={root} pg={pg} n={k + 1} w={w} h={h} ok={ok} px={Math.min(1800, Math.ceil((w * (window.devicePixelRatio || 1)) / 100) * 100)} scroller={box} onClick={(e) => void onClick(e, pg.index, pg.width, pg.height)}>
                {hits.root === root && hits.hits.map((hit, i) => hit.page === pg.index + 1 && (
                  <div key={i} className={cx("pointer-events-none absolute rounded-sm", i === hits.index ? "bg-warn/60 outline outline-2 outline-warn" : "bg-warn/35")}
                    style={{ left: hit.x * scale, top: hit.y * scale, width: hit.w * scale, height: hit.h * scale }} />
                ))}
                {flash && flash.page === pg.index + 1 && (
                  <div key={flash.key} className="locate-box pointer-events-none absolute rounded border-2 border-acc bg-acc/25" style={{ left: flash.x * scale - 6, top: flash.y * scale - 12, width: 120 * scale, height: 18 * scale }} />
                )}
              </PageView>
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
