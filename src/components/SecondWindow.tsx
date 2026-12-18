// Deuxième fenêtre : l'aperçu seul (pour un deuxième écran) ou l'écran du présentateur (page actuelle, suivante,
// chronomètre, heure). Elle ne compile rien : la fenêtre principale lui annonce les pages, elle les fait dessiner par le moteur.
import { emit, listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { detectLang, startI18n, type UiLang } from "../i18n";
import { clock, elapsed, EV, keyStep, pause, type PageInfo, type PagesMsg, type PresentMsg, type Timer, type WindowKind } from "../lib/second-window";

/** Nom du projet (dernier dossier du chemin, avec / ou \\). */
export const projectName = (root: string) => root.split(/[\\/]/).filter(Boolean).pop() ?? root;

// Images déjà dessinées (empreinte + largeur) : revoir une page est immédiat. Les plus anciennes sont libérées.
const cache = new Map<string, Promise<string | null>>();
function image(root: string, pg: PageInfo, widthPx: number): Promise<string | null> {
  const w = Math.min(4096, Math.ceil(widthPx / 256) * 256);
  const key = `${pg.hash}@${w}`;
  let got = cache.get(key);
  if (!got) {
    got = api.renderPage(root, pg.index, pg.hash, w)
      .then((r) => (r ? (r.kind === "svg" ? URL.createObjectURL(new Blob([r.data], { type: "image/svg+xml" })) : r.data) : null))
      .catch(() => null);
    cache.set(key, got);
    if (cache.size > 80) {
      const [old, p] = cache.entries().next().value!;
      cache.delete(old);
      void p.then((u) => u?.startsWith("blob:") && URL.revokeObjectURL(u));
    }
  }
  return got;
}

/** Une page, dessinée quand elle approche de l'écran (`eager` : tout de suite). */
function Page({ root, pg, width, eager, label }: { root: string; pg: PageInfo; width: number; eager?: boolean; label: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [seen, setSeen] = useState(!!eager);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "800px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    void image(root, pg, width * (window.devicePixelRatio || 1)).then((u) => live && u && setUrl(u));
    return () => { live = false; };
  }, [seen, root, pg.hash, pg.index, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = (width * pg.height) / Math.max(pg.width, 1);
  return (
    <div ref={ref} className="relative mx-auto bg-white shadow-lg" style={{ width, height: h }} role="img" aria-label={label}>
      {url && <img src={url} alt="" draggable={false} className="absolute inset-0 h-full w-full" />}
    </div>
  );
}

/** Taille d'un élément, suivie quand la fenêtre change. */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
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
  const [box, size] = useSize<HTMLDivElement>();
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

export function Presenter({ root }: { root: string }) {
  const pages = usePages(root);
  const [st, setSt] = useState<PresentMsg | null>(null);
  const [ended, setEnded] = useState(false);
  const [timer, setTimer] = useState<Timer>({ since: Date.now(), kept: 0 });
  const [now, setNow] = useState(Date.now());
  const [cur, curSize] = useSize<HTMLDivElement>();
  const [nxt, nxtSize] = useSize<HTMLDivElement>();
  useEffect(() => {
    const off = listen<PresentMsg>(EV.present, (e) => {
      if (e.payload.root !== root) return;
      if (e.payload.on) { setSt(e.payload); setEnded(false); } else setEnded(true);
    });
    return () => void off.then((f) => f()).catch(() => {});
  }, [root]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, []);
  const i = st?.i ?? 0, n = st?.n ?? pages?.length ?? 0;
  const go = (k: number) => void emit(EV.go, { root, i: k }).catch(() => {});
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const to = keyStep(e.key, i, n);
      if (to === null) return;
      e.preventDefault();
      if (to !== i) go(to);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }); // nouvelle page ou nombre de pages : l'écouteur est reposé
  const page = pages?.[i], next = pages?.[i + 1];
  return (
    <div className="flex h-screen flex-col bg-black p-4 text-neutral-200">
      <div className="mb-3 flex items-center gap-4 text-[13px]">
        <span className="text-3xl font-semibold tabular-nums" data-no-i18n data-testid="presenter-timer">{clock(elapsed(timer, now))}</span>
        <button className="rounded bg-neutral-800 px-2 py-1 hover:bg-neutral-700" onClick={() => setTimer((t) => pause(t, Date.now()))}>{timer.since === null ? "▶ Reprendre" : "⏸ Pause"}</button>
        <button className="rounded bg-neutral-800 px-2 py-1 hover:bg-neutral-700" onClick={() => setTimer({ since: timer.since === null ? null : Date.now(), kept: 0 })}>↺ Remettre à zéro</button>
        <span className="flex-1" />
        <span className="tabular-nums text-neutral-400" data-no-i18n>{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span className="text-xl tabular-nums" data-no-i18n>{n ? `${i + 1} / ${n}` : ""}</span>
      </div>
      {ended ? <p className="grid flex-1 place-items-center text-neutral-400">La présentation est terminée. Vous pouvez fermer cette fenêtre.</p>
        : !st ? <p className="grid flex-1 place-items-center text-neutral-400">Lancez la présentation (F5) dans la fenêtre principale.</p>
        : (
          <div className="flex min-h-0 flex-1 gap-4">
            <div className="flex min-w-0 flex-[2] flex-col">
              <div className="mb-1 text-[12px] text-neutral-500">Page affichée</div>
              <div ref={cur} className="grid min-h-0 flex-1 place-items-center">
                {page && curSize.w > 0 && <Page key={page.hash} root={root} pg={page} width={fitWidth(page, curSize.w, curSize.h)} eager label={`Page ${i + 1}`} />}
              </div>
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="mb-1 text-[12px] text-neutral-500">Page suivante</div>
              <div ref={nxt} className="grid h-1/2 place-items-center">
                {next ? nxtSize.w > 0 && <Page key={next.hash} root={root} pg={next} width={fitWidth(next, nxtSize.w, nxtSize.h)} eager label={`Page ${i + 2}`} />
                  : <p className="text-neutral-500">Fin du document</p>}
              </div>
              <div className="mt-4 flex gap-2">
                <button className="flex-1 rounded bg-neutral-800 py-3 text-lg hover:bg-neutral-700 disabled:opacity-40" disabled={i <= 0} onClick={() => go(i - 1)}>◀ Précédente</button>
                <button className="flex-1 rounded bg-neutral-700 py-3 text-lg hover:bg-neutral-600 disabled:opacity-40" disabled={i >= n - 1} onClick={() => go(i + 1)}>Suivante ▶</button>
              </div>
              <p className="mt-3 text-[12px] text-neutral-500">Flèches, espace ou Page suivante / précédente : changer de page. Posez cette fenêtre sur votre écran, la présentation sur le projecteur.</p>
            </div>
          </div>
        )}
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
