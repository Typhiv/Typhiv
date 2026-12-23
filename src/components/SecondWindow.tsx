// Deuxième fenêtre : l'aperçu seul (pour un deuxième écran) ou l'écran du présentateur (page actuelle, suivante,
// chronomètre, heure). Elle ne compile rien : la fenêtre principale lui annonce les pages, elle les fait dessiner par le moteur.
import { emit, listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { detectLang, startI18n, t, type UiLang } from "../i18n";
import { emptyLayer, onPage, type Layer, type Pt } from "../lib/annotations";
import { clock, elapsed, EV, pause, type LaserMsg, type LayerOp, type NoteDoneMsg, type NoteDraft, type NoteDraftMsg, type NoteDraftsMsg, type NoteSaveMsg, type PageInfo, type PagesMsg, type PresentMsg, type Screen, type Timer, type PlayerOp, type PlayerState, type VideoOpMsg, type VideosMsg, type WindowKind, sizeWatcher } from "../lib/second-window";
import { noteAtPage, notesAt, positionText, presentKey, slideAt, slidesOf, timeState } from "../lib/slides";
import { clampSplit, readSplit, saveSplit, swipeDir, type Split } from "../lib/presenter-layout";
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
const PLANNED = "typhiv-duree-prevue";
const readPlanned = () => { try { const n = Number(localStorage.getItem(PLANNED)); return n > 0 && n < 1000 ? n : 0; } catch { return 0; } };

/** Poignée à tirer entre deux zones de l'écran du présentateur. */
function Splitter({ dir, onMove, label }: { dir: "x" | "y"; onMove: (clientX: number, clientY: number) => void; label: string }) {
  const [on, setOn] = useState(false);
  return (
    <div role="separator" aria-orientation={dir === "x" ? "vertical" : "horizontal"} aria-label={label} title={label}
      className={"group relative shrink-0 touch-none " + (dir === "x" ? "w-3 cursor-col-resize" : "h-3 cursor-row-resize")}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setOn(true); }}
      onPointerMove={(e) => on && onMove(e.clientX, e.clientY)}
      onPointerUp={() => setOn(false)} onPointerCancel={() => setOn(false)}>
      <div className={"absolute rounded bg-neutral-700 group-hover:bg-neutral-400 " + (on ? "bg-neutral-300 " : "") + (dir === "x" ? "inset-y-6 left-1 w-1" : "inset-x-6 top-1 h-1")} />
    </div>
  );
}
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
  const [split, setSplit] = useState<Split>(readSplit);
  const [planned, setPlanned] = useState(readPlanned);
  /** Notes tapées, pas encore dans le document (clé : première page de la diapositive) ; la fenêtre principale en garde une copie. */
  const [drafts, setDrafts] = useState<Record<number, NoteDraft>>({});
  const [writingNote, setWritingNote] = useState(false);
  const [noteMsg, setNoteMsg] = useState<string | null>(null);
  const [videos, setVideos] = useState<PlayerState[]>([]);
  const area = useRef<HTMLDivElement>(null);
  const topRow = useRef<HTMLDivElement>(null);
  const firstRef = useRef(-1);
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const [cur, curSize] = useSize();
  const [nxt, nxtSize] = useSize();
  useEffect(() => {
    const off = listen<PresentMsg>(EV.present, (e) => {
      if (e.payload.root !== root) return;
      if (e.payload.on) { setSt(e.payload); setEnded(false); } else setEnded(true);
    });
    const off2 = listen<{ root: string; layer: Layer }>(EV.layer, (e) => { if (e.payload.root === root) setLayer(e.payload.layer); });
    const off3 = listen<NoteDoneMsg>(EV.noteDone, (e) => {
      if (e.payload.root !== root) return;
      const { first, text, ok, error } = e.payload;
      if (!ok) { setNoteMsg(error ?? t("La note n'a pas été changée.")); return; }
      setDrafts((d) => { if (d[first]?.text !== text) return d; const next = { ...d }; delete next[first]; return next; });
      setNoteMsg(null);
      if (firstRef.current === first) setWritingNote(false);
    });
    const offD = listen<NoteDraftsMsg>(EV.noteDrafts, (e) => { if (e.payload.root === root) setDrafts(Object.fromEntries(e.payload.drafts.map((d) => [d.first, d]))); });
    const off4 = listen<VideosMsg>(EV.videos, (e) => { if (e.payload.root === root) setVideos(e.payload.videos); });
    return () => { for (const o of [off, off2, off3, off4, offD]) void o.then((f) => f()).catch(() => {}); };
  }, [root]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, []);
  useEffect(() => { try { localStorage.setItem(NOTES_SIZE, String(size)); } catch { /* stockage indisponible */ } }, [size]);
  useEffect(() => { try { localStorage.setItem(PLANNED, String(planned)); } catch { /* stockage indisponible */ } }, [planned]);
  useEffect(() => saveSplit(split), [split]);
  const all = pages ?? [];
  const slides = slidesOf(all);
  const i = st?.i ?? 0, n = st?.n ?? all.length;
  const screen: Screen = st?.screen ?? "page";
  const go = (k: number) => void emit(EV.go, { root, i: Math.max(0, Math.min(k, n - 1)) }).catch(() => {});
  const setScreen = (s: Screen) => void emit(EV.screen, { root, screen: screen === s ? "page" : s }).catch(() => {});
  const op = (o: LayerOp) => void emit(EV.layerOp, { root, op: o }).catch(() => {});
  const videoOp = (op: PlayerOp, key?: string) => void emit(EV.videoOp, { root, op, ...(key ? { key } : {}) } satisfies VideoOpMsg).catch(() => {});
  const sendLaser = (at: Pt | null) => { setLaser(at); void emit(EV.laser, { root, at: at ? { page: i + 1, x: at[0], y: at[1] } : null } satisfies LaserMsg).catch(() => {}); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (grid) return; // la grille a ses propres touches
      if (writing()) return; // fenêtre d’écriture d’une annotation ouverte
      const a = presentKey(e.key);
      if (!a || ((a === "play" || a === "mute") && (e.repeat || e.ctrlKey || e.metaKey))) return;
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
      else if (a === "play") videoOp("toggle");
      else if (a === "mute") videoOp("mute");
      else if (a === "quit") setTool(null);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }); // nouvelle page ou nombre de pages : l'écouteur est reposé
  useEffect(() => { if (tool !== "laser" && laser) sendLaser(null); }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = all[i], next = all[i + 1];
  const notes = notesAt(all, slides, i);
  const place = noteAtPage(all, slides, i);
  const slide = slides[slideAt(slides, i)];
  firstRef.current = slide?.first ?? -1;
  useEffect(() => { setWritingNote(false); setNoteMsg(null); }, [slide?.first]);
  const draft = slide ? drafts[slide.first] : undefined;
  /** Une note peut être écrite ici : celle du document, ou une nouvelle s'il n'y en a pas. */
  const canWrite = !!slide && (!!place || !notes);
  const pos = n ? positionText(slides, i, n) : null;
  const spent = elapsed(timer, now);
  const ts = timeState(spent, planned);
  const left = planned > 0 ? planned * 60_000 - spent : 0;
  const typeNote = (text: string) => {
    if (!slide) return;
    const was = draft ? draft.was : place?.text ?? null;
    const d: NoteDraft = { first: slide.first, last: slide.last, slide: slides.indexOf(slide) + 1, hash: all[slide.first]?.hash ?? "", text, was };
    setDrafts((x) => ({ ...x, [slide.first]: d }));
    void emit(EV.noteDraft, { root, first: slide.first, draft: d } satisfies NoteDraftMsg).catch(() => {});
  };
  const forgetNote = () => {
    setWritingNote(false); setNoteMsg(null);
    if (!slide) return;
    setDrafts((x) => { const next = { ...x }; delete next[slide.first]; return next; });
    void emit(EV.noteDraft, { root, first: slide.first, draft: null } satisfies NoteDraftMsg).catch(() => {});
  };
  const saveNote = () => {
    if (!draft || draft.text === (draft.was ?? "")) { forgetNote(); return; }
    setNoteMsg(t("Enregistrement…"));
    void emit(EV.noteEdit, { root, draft } satisfies NoteSaveMsg).catch(() => {});
  };
  const startNote = () => { if (canWrite) { setNoteMsg(null); setWritingNote(true); } };
  // Glisser le doigt sur la diapositive montrée : suivante (vers la gauche) ou précédente (vers la droite), si aucun outil n'est pris.
  const swipeStart = (e: React.PointerEvent) => { if (!tool && e.pointerType !== "mouse") swipe.current = { x: e.clientX, y: e.clientY, t: Date.now() }; };
  const swipeEnd = (e: React.PointerEvent) => {
    const s0 = swipe.current;
    swipe.current = null;
    if (!s0 || tool) return;
    const d = swipeDir(e.clientX - s0.x, e.clientY - s0.y, Date.now() - s0.t);
    if (d) go(i + d);
  };
  const small = "rounded bg-neutral-800 px-2 py-1 hover:bg-neutral-700";
  const on = (b: boolean) => (b ? "rounded bg-white px-2 py-1 text-black" : small);
  return (
    <div className="flex h-screen flex-col gap-3 bg-black p-3 text-neutral-200">
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        <span className={"text-3xl font-semibold tabular-nums " + (ts === "over" ? "text-red-500" : ts === "soon" ? "text-amber-400" : "")} data-no-i18n data-testid="presenter-timer" data-state={ts}>{clock(spent)}</span>
        {planned > 0 && (
          <span className={"tabular-nums " + (ts === "over" ? "font-semibold text-red-500" : ts === "soon" ? "text-amber-400" : "text-neutral-400")} data-testid="presenter-left">
            {left >= 0 ? t("reste {d}", { d: clock(left) }) : t("dépassé de {d}", { d: clock(-left) })}
          </span>
        )}
        <label className="flex items-center gap-1 text-neutral-400" title="Durée prévue : le chronomètre devient orange à la fin, rouge une fois dépassée (0 : pas de durée)">
          Durée prévue
          <input type="number" min={0} max={999} value={planned || ""} placeholder="—" onChange={(e) => setPlanned(Math.max(0, Math.min(999, Math.round(Number(e.target.value) || 0))))}
            className="w-14 rounded bg-neutral-800 px-1.5 py-0.5 text-right text-neutral-100" aria-label="Durée prévue en minutes" data-testid="presenter-planned" />
          min
        </label>
        <button className={small} onClick={() => setTimer((x) => pause(x, Date.now()))}>{timer.since === null ? "▶ Reprendre" : "⏸ Pause"}</button>
        <button className={small} onClick={() => setTimer({ since: timer.since === null ? null : Date.now(), kept: 0 })}>↺ Remettre à zéro</button>
        <span className="tabular-nums text-neutral-400" data-no-i18n>{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span className="flex-1" />
        <button className={small} onClick={() => setGrid(true)} title="Toutes les diapositives (G)">▦ Toutes les diapositives</button>
        <button className={on(screen === "black")} onClick={() => setScreen("black")} title="Le public voit un écran noir (B) ; encore une fois pour revenir">⬛ Écran noir</button>
        <button className={on(screen === "white")} onClick={() => setScreen("white")} title="Le public voit un écran blanc (W)">⬜ Blanc</button>
        <span className="flex flex-col items-end leading-tight" data-testid="presenter-position">
          {pos && <span className="text-xl tabular-nums">{pos.slide}{pos.step && <span className="text-neutral-400"> · {pos.step}</span>}</span>}
          {pos && <span className="text-[12px] text-neutral-500">{pos.left}</span>}
        </span>
      </div>
      {ended ? <p className="grid flex-1 place-items-center text-neutral-400">La présentation est terminée. Vous pouvez fermer cette fenêtre.</p>
        : !st ? <p className="grid flex-1 place-items-center text-neutral-400">Lancez la présentation (F5) dans la fenêtre principale.</p>
        : (
          <>
            {videos.map((v) => <VideoBar key={v.key} v={v} run={(op) => videoOp(op, v.key)} />)}
            <div ref={area} className="flex min-h-0 flex-1 flex-col">
            <div ref={topRow} className="flex min-h-0" style={{ flex: `${split.top} 1 0` }}>
              <div className="flex min-w-0 flex-col" style={{ flex: `${split.cur} 1 0` }}>
                <div className="mb-1 flex items-center gap-2 text-[12px] text-neutral-500">
                  <span>Diapositive montrée</span>
                  {screen !== "page" && <span className="rounded bg-amber-500 px-1.5 text-black">{screen === "black" ? "Le public voit un écran noir" : "Le public voit un écran blanc"}</span>}
                </div>
                <div ref={cur} className="grid min-h-0 flex-1 place-items-center" onPointerDown={swipeStart} onPointerUp={swipeEnd} onPointerCancel={() => { swipe.current = null; }}>
                  {page && curSize.w > 0 && (
                    <Page key={page.hash} root={root} pg={page} width={fitWidth(page, curSize.w, curSize.h)} eager label={`Page ${i + 1}`}>
                      <AnnotationLayer root={root} page={i + 1} width={page.width} height={page.height} anns={onPage(layer, i + 1)} tool={tool} pen={pen} onOp={op} laser={laser} onLaser={sendLaser} />
                    </Page>
                  )}
                </div>
              </div>
              <Splitter dir="x" label="Tirer pour changer la place de la diapositive montrée et de la suivante" onMove={(x) => {
                const b = topRow.current?.getBoundingClientRect();
                if (b && b.width > 0) setSplit((v) => clampSplit({ ...v, cur: (x - b.left) / b.width }));
              }} />
              <div className="@container flex min-w-[150px] flex-col" style={{ flex: `${1 - split.cur} 1 0` }}>
                <div className="mb-1 text-[12px] text-neutral-500">Suivante</div>
                <div ref={nxt} className="grid min-h-0 flex-1 place-items-center">
                  {next ? nxtSize.w > 0 && (
                    <Page key={next.hash} root={root} pg={next} width={fitWidth(next, nxtSize.w, nxtSize.h)} eager label={`Page ${i + 2}`}>
                      <AnnotationLayer root={root} page={i + 2} width={next.width} height={next.height} anns={onPage(layer, i + 2)} tool={null} pen={pen} />
                    </Page>
                  ) : <p className="text-neutral-500">Fin du document</p>}
                </div>
                <div className="mt-2 flex gap-2">
                  {/* Zone étroite : flèches seules (avant, le texte passait sur deux lignes). */}
                  <button className="min-h-12 min-w-0 flex-1 truncate whitespace-nowrap rounded bg-neutral-800 px-2 py-2.5 text-lg hover:bg-neutral-700 disabled:opacity-40" disabled={i <= 0} onClick={() => go(i - 1)}
                    title="Précédente" aria-label="Précédente" data-testid="presenter-prev">◀<span className="hidden @[260px]:inline"> Précédente</span></button>
                  <button className="min-h-12 min-w-0 flex-1 truncate whitespace-nowrap rounded bg-neutral-700 px-2 py-2.5 text-lg hover:bg-neutral-600 disabled:opacity-40" disabled={i >= n - 1} onClick={() => go(i + 1)}
                    title="Suivante" aria-label="Suivante" data-testid="presenter-next"><span className="hidden @[260px]:inline">Suivante </span>▶</button>
                </div>
              </div>
            </div>
            <Splitter dir="y" label="Tirer pour changer la place des diapositives et des notes" onMove={(_, y) => {
              const b = area.current?.getBoundingClientRect();
              if (b && b.height > 0) setSplit((v) => clampSplit({ ...v, top: (y - b.top) / b.height }));
            }} />
            <div className="flex min-h-[70px] flex-col rounded-lg bg-neutral-900 p-3" style={{ flex: `${1 - split.top} 1 0` }}>
              <div className="mb-1 flex items-center gap-2 text-[12px] text-neutral-500">
                <span>Notes</span>
                {noteMsg && <span className="text-amber-400" data-testid="presenter-note-msg">{noteMsg}</span>}
                <span className="flex-1" />
                {!writingNote && canWrite && <button className="rounded px-1.5 hover:bg-neutral-700" data-testid="presenter-note-edit" title="La note est ajoutée à votre document, sans rien changer à la diapositive" onClick={startNote}>{draft || place?.text ? "✎ Modifier" : "＋ Ajouter une note"}</button>}
                {(writingNote || draft) && <>
                  <button className="rounded bg-neutral-200 px-2 text-black hover:bg-white" data-testid="presenter-note-save" onClick={saveNote}>Enregistrer</button>
                  <button className="rounded px-1.5 hover:bg-neutral-700" onClick={forgetNote}>Annuler</button>
                </>}
                <button className="rounded px-1.5 hover:bg-neutral-700" title="Texte plus petit" onClick={() => setSize((x) => Math.max(12, x - 2))}>A−</button>
                <button className="rounded px-1.5 hover:bg-neutral-700" title="Texte plus grand" onClick={() => setSize((x) => Math.min(48, x + 2))}>A+</button>
              </div>
              {writingNote ? (
                <textarea autoFocus value={draft?.text ?? place?.text ?? ""} spellCheck data-writing data-testid="presenter-note-text" aria-label="Texte de la note"
                  onChange={(e) => typeNote(e.target.value)}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") setWritingNote(false); if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNote(); } }}
                  className="min-h-0 flex-1 resize-none rounded bg-neutral-950 p-2 font-mono leading-snug text-neutral-100 outline-none ring-1 ring-neutral-700 focus:ring-neutral-400" style={{ fontSize: Math.min(size, 24) }} />
              ) : (
                <div className={"min-h-0 flex-1 overflow-auto whitespace-pre-wrap leading-snug" + (canWrite && !notes && !draft ? " cursor-text" : "")} style={{ fontSize: size }} data-testid="presenter-notes" data-no-i18n={notes || draft ? true : undefined}
                  onClick={() => { if (!notes && !draft) startNote(); }} onDoubleClick={startNote}>
                  {draft?.text || notes || <span className="text-[13px] text-neutral-500">Pas de note pour cette diapositive. Cliquez ici pour en écrire une.</span>}
                </div>
              )}
              {writingNote ? <div className="mt-1 text-[11px] text-neutral-500">Ctrl+Entrée : enregistrer dans le document · Échap : fermer sans perdre le texte</div>
                : draft && <div className="mt-1 text-[11px] text-amber-400" data-testid="presenter-note-waiting">Pas encore dans le document : Typhiv vous proposera de l'enregistrer quand vous quitterez la présentation.</div>}
              {!writingNote && notes && !place && <div className="mt-1 text-[11px] text-neutral-600">Cette note ne peut être changée que dans l'éditeur (plusieurs notes sur la page, ou note écrite autrement que #notes[…]).</div>}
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

/** Vidéo de la diapositive, commandée d'ici ; l'image et le son restent dans la présentation. */
export function VideoBar({ v, run }: { v: PlayerState; run: (op: PlayerOp) => void }) {
  const b = "min-h-10 rounded bg-neutral-700 px-3 py-1.5 text-[15px] hover:bg-neutral-600 disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-neutral-900 px-3 py-2" data-testid="presenter-video" data-paused={v.paused} data-muted={v.muted}>
      <button className={b} disabled={!v.ready} onClick={() => run("toggle")} title={t("Lancer ou arrêter la vidéo (K)")} data-testid="presenter-video-toggle">{v.paused ? t("▶ Lancer la vidéo") : t("⏸ Arrêter la vidéo")}</button>
      <button className={b} disabled={!v.ready} onClick={() => run("mute")} title={t("Couper ou remettre le son (M)")} data-testid="presenter-video-mute">{v.muted ? t("🔇 Remettre le son") : t("🔊 Couper le son")}</button>
      <button className={b} disabled={!v.ready} onClick={() => run("restart")} title={t("Recommencer la vidéo depuis le début")} aria-label={t("Recommencer la vidéo depuis le début")}>↺</button>
      <span className="min-w-0 flex-1 truncate text-[13px] text-neutral-400" data-no-i18n>{v.name}</span>
      {v.d > 0 && <span className="tabular-nums" data-testid="presenter-video-time">{clock(v.t * 1000)} / {clock(v.d * 1000)} · {t("reste {d}", { d: clock(Math.max(0, v.d - v.t) * 1000) })}</span>}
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
