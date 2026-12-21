// Deuxième fenêtre : l'aperçu seul (pour un deuxième écran) ou l'écran du présentateur (page actuelle, suivante,
// chronomètre, heure). Elle ne compile rien : la fenêtre principale lui annonce les pages, elle les fait dessiner par le moteur.
import { emit, listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { api } from "../api";
import { detectLang, startI18n, t, type UiLang } from "../i18n";
import { emptyLayer, onPage, type Layer, type Pt } from "../lib/annotations";
import { clock, elapsed, EV, pause, type LaserMsg, type LayerOp, type PageInfo, type PagesMsg, type PresentMsg, type Screen, type Timer, type WindowKind, sizeWatcher } from "../lib/second-window";
import { notesAt, positionLabel, presentKey, slidesOf } from "../lib/slides";
import { AnnotationLayer, writing, AnnotationToolbar, DEFAULT_PEN, type Pen, type Tool } from "./AnnotationLayer";
import { Page, SlideGrid } from "./PageImage";

/** Nom du projet (dernier dossier du chemin, avec / ou \\). */
export const projectName = (root: string) => root.split(/[\\/]/).filter(Boolean).pop() ?? root;

/** Taille d'un élément, suivie quand la fenêtre change, même si l'élément n'apparaît qu'après coup (voir `sizeWatcher`). */
function useSize() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [ref] = useState(() => sizeWatcher(setSize));
  return [ref, size] as const;
}

function usePages(root: string) {
  const [pages, setPages] = useState<PageInfo[] | null>(null);
  useEffect(() => {
    const off = listen<PagesMsg>(EV.pages, (e) => { if (e.payload.root === root) setPages(e.payload.pages); });
    void off.then(() => emit(EV.hello, { root })).catch(() => {});
    return () => void off.then((f) => f()).catch(() => {});
  }, [root]);
  return pages;
}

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
          : size.w > 0 && <div className="space-y-4">{pages.map((pg, i) => <Page key={pg.index} root={root} pg={pg} width={width} eager={i < 2} label={`Page ${i + 1}`} />)}</div>}
      </div>
    </div>
  );
}

/** Plus grande page qui tient dans la place donnée. */
const fitWidth = (pg: PageInfo | undefined, w: number, h: number) => (pg ? Math.max(40, Math.min(w, (h * pg.width) / Math.max(pg.height, 1))) : 0);

const NOTES_SIZE = "typhiv-notes-size";
const readSize = () => { try { const n = Number(localStorage.getItem(NOTES_SIZE)); return n >= 12 && n <= 48 ? n : 20; } catch { return 20; } };

/**
 * Écran du présentateur : diapositive montrée et suivante, les plus grandes possible, notes en dessous, chronomètre, heure,
 * grille de toutes les diapositives (G), écran noir / blanc (B / W), pointeur laser (L) et annotations (D), vus par le public.
 */
export function Presenter({ root }: { root: string }) {
  const pages = usePages(root);
  const [st, setSt] = useState<PresentMsg | null>(null);
  const [ended, setEnded] = useState(false);
  const [timer, setTimer] = useState<Timer>({ since: Date.now(), kept: 0 });
  const [now, setNow] = useState(Date.now());
  const [layer, setLayer] = useState<Layer>(emptyLayer);
  const [grid, setGrid] = useState(false);
  const [tool, setTool] = useState<Tool | null>(null);
  const [pen, setPen] = useState<Pen>(() => ({ ...DEFAULT_PEN, label: t(DEFAULT_PEN.label) }));
  const [laser, setLaser] = useState<Pt | null>(null);
  const [size, setSize] = useState(readSize);
  const [cur, curSize] = useSize();
  const [nxt, nxtSize] = useSize();
  useEffect(() => {
    const off = listen<PresentMsg>(EV.present, (e) => {
      if (e.payload.root !== root) return;
      if (e.payload.on) { setSt(e.payload); setEnded(false); } else setEnded(true);
    });
    const off2 = listen<{ root: string; layer: Layer }>(EV.layer, (e) => { if (e.payload.root === root) setLayer(e.payload.layer); });
    return () => { void off.then((f) => f()).catch(() => {}); void off2.then((f) => f()).catch(() => {}); };
  }, [root]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, []);
  useEffect(() => { try { localStorage.setItem(NOTES_SIZE, String(size)); } catch { /* stockage indisponible */ } }, [size]);
  const all = pages ?? [];
  const slides = slidesOf(all);
  const i = st?.i ?? 0, n = st?.n ?? all.length;
  const screen: Screen = st?.screen ?? "page";
  const go = (k: number) => void emit(EV.go, { root, i: Math.max(0, Math.min(k, n - 1)) }).catch(() => {});
  const setScreen = (s: Screen) => void emit(EV.screen, { root, screen: screen === s ? "page" : s }).catch(() => {});
  const op = (o: LayerOp) => void emit(EV.layerOp, { root, op: o }).catch(() => {});
  const sendLaser = (at: Pt | null) => { setLaser(at); void emit(EV.laser, { root, at: at ? { page: i + 1, x: at[0], y: at[1] } : null } satisfies LaserMsg).catch(() => {}); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (grid) return; // la grille a ses propres touches
      if (writing()) return; // fenêtre d’écriture d’une annotation ouverte
      const a = presentKey(e.key);
      if (!a) return;
      e.preventDefault();
      if (a === "next") go(i + 1);
      else if (a === "prev") go(i - 1);
      else if (a === "first") go(0);
      else if (a === "last") go(n - 1);
      else if (a === "black") setScreen("black");
      else if (a === "white") setScreen("white");
      else if (a === "grid") setGrid(true);
      else if (a === "laser") setTool((x) => (x === "laser" ? null : "laser"));
      else if (a === "pen") setTool((x) => (x === "stylo" ? null : "stylo"));
      else if (a === "quit") setTool(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }); // nouvelle page ou nombre de pages : l'écouteur est reposé
  useEffect(() => { if (tool !== "laser" && laser) sendLaser(null); }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = all[i], next = all[i + 1];
  const notes = notesAt(all, slides, i);
  const small = "rounded bg-neutral-800 px-2 py-1 hover:bg-neutral-700";
  const on = (b: boolean) => (b ? "rounded bg-white px-2 py-1 text-black" : small);
  return (
    <div className="flex h-screen flex-col gap-3 bg-black p-3 text-neutral-200">
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        <span className="text-3xl font-semibold tabular-nums" data-no-i18n data-testid="presenter-timer">{clock(elapsed(timer, now))}</span>
        <button className={small} onClick={() => setTimer((x) => pause(x, Date.now()))}>{timer.since === null ? "▶ Reprendre" : "⏸ Pause"}</button>
        <button className={small} onClick={() => setTimer({ since: timer.since === null ? null : Date.now(), kept: 0 })}>↺ Remettre à zéro</button>
        <span className="tabular-nums text-neutral-400" data-no-i18n>{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span className="flex-1" />
        <button className={small} onClick={() => setGrid(true)} title="Toutes les diapositives (G)">▦ Toutes les diapositives</button>
        <button className={on(screen === "black")} onClick={() => setScreen("black")} title="Le public voit un écran noir (B) ; encore une fois pour revenir">⬛ Écran noir</button>
        <button className={on(screen === "white")} onClick={() => setScreen("white")} title="Le public voit un écran blanc (W)">⬜ Blanc</button>
        <span className="text-xl tabular-nums" data-no-i18n data-testid="presenter-position">{n ? positionLabel(slides, i) : ""}</span>
      </div>
      {ended ? <p className="grid flex-1 place-items-center text-neutral-400">La présentation est terminée. Vous pouvez fermer cette fenêtre.</p>
        : !st ? <p className="grid flex-1 place-items-center text-neutral-400">Lancez la présentation (F5) dans la fenêtre principale.</p>
        : (
          <>
            <div className="flex min-h-0 flex-[3] gap-3">
              <div className="flex min-w-0 flex-[3] flex-col">
                <div className="mb-1 flex items-center gap-2 text-[12px] text-neutral-500">
                  <span>Diapositive montrée</span>
                  {screen !== "page" && <span className="rounded bg-amber-500 px-1.5 text-black">{screen === "black" ? "Le public voit un écran noir" : "Le public voit un écran blanc"}</span>}
                </div>
                <div ref={cur} className="grid min-h-0 flex-1 place-items-center">
                  {page && curSize.w > 0 && (
                    <Page key={page.hash} root={root} pg={page} width={fitWidth(page, curSize.w, curSize.h)} eager label={`Page ${i + 1}`}>
                      <AnnotationLayer root={root} page={i + 1} width={page.width} height={page.height} anns={onPage(layer, i + 1)} tool={tool} pen={pen} onOp={op} laser={laser} onLaser={sendLaser} />
                    </Page>
                  )}
                </div>
              </div>
              <div className="flex min-w-0 flex-[2] flex-col">
                <div className="mb-1 text-[12px] text-neutral-500">Suivante</div>
                <div ref={nxt} className="grid min-h-0 flex-1 place-items-center">
                  {next ? nxtSize.w > 0 && (
                    <Page key={next.hash} root={root} pg={next} width={fitWidth(next, nxtSize.w, nxtSize.h)} eager label={`Page ${i + 2}`}>
                      <AnnotationLayer root={root} page={i + 2} width={next.width} height={next.height} anns={onPage(layer, i + 2)} tool={null} pen={pen} />
                    </Page>
                  ) : <p className="text-neutral-500">Fin du document</p>}
                </div>
                <div className="mt-2 flex gap-2">
                  <button className="flex-1 rounded bg-neutral-800 py-2.5 text-lg hover:bg-neutral-700 disabled:opacity-40" disabled={i <= 0} onClick={() => go(i - 1)}>◀ Précédente</button>
                  <button className="flex-1 rounded bg-neutral-700 py-2.5 text-lg hover:bg-neutral-600 disabled:opacity-40" disabled={i >= n - 1} onClick={() => go(i + 1)}>Suivante ▶</button>
                </div>
              </div>
            </div>
            <div className="flex min-h-[90px] flex-1 flex-col rounded-lg bg-neutral-900 p-3">
              <div className="mb-1 flex items-center gap-2 text-[12px] text-neutral-500">
                <span>Notes</span>
                <span className="flex-1" />
                <button className="rounded px-1.5 hover:bg-neutral-700" title="Texte plus petit" onClick={() => setSize((x) => Math.max(12, x - 2))}>A−</button>
                <button className="rounded px-1.5 hover:bg-neutral-700" title="Texte plus grand" onClick={() => setSize((x) => Math.min(48, x + 2))}>A+</button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap leading-snug" style={{ fontSize: size }} data-testid="presenter-notes" data-no-i18n={notes ? true : undefined}>
                {notes || <span className="text-[13px] text-neutral-500">Pas de note pour cette diapositive. Écrivez #notes[…] dans le document (menu « / » : Note du présentateur).</span>}
              </div>
            </div>
            <div className="flex justify-center">
              <AnnotationToolbar tool={tool} setTool={setTool} pen={pen} setPen={setPen} onClear={() => op({ kind: "clear", page: i + 1 })} />
            </div>
          </>
        )}
      {grid && pages && <SlideGrid root={root} pages={pages} slides={slides} current={i} onPick={(k) => { go(k); setGrid(false); }} onClose={() => setGrid(false)} />}
    </div>
  );
}

/** Point d'entrée de la deuxième fenêtre : langue et thème comme dans la fenêtre principale, puis l'affichage demandé. */
export function SecondWindow({ kind, root }: { kind: WindowKind; root: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Même thème que la fenêtre principale (gardé par le navigateur intégré, commun aux deux fenêtres).
    let light = false;
    try { light = localStorage.getItem("typhive-theme") === "light"; } catch { /* stockage indisponible */ }
    document.documentElement.dataset.theme = light ? "light" : "dark";
    void api.getSettings().then((s) => {
      const saved = s.prefs["uiLang"];
      const lang: UiLang = saved === "fr" || saved === "en" || saved === "de" ? saved : detectLang();
      startI18n(lang);
    }).catch(() => startI18n(detectLang())).finally(() => setReady(true));
  }, []);
  // Écran « Bonjour » de index.html : retiré ici aussi (seule la fenêtre principale le faisait).
  useEffect(() => {
    if (ready) document.getElementById("splash")?.remove();
  }, [ready]);
  if (!ready) return null;
  return kind === "preview" ? <PreviewOnly root={root} /> : <Presenter root={root} />;
}
