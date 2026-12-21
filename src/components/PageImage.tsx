// Image d'une page dessinée par le moteur, à la taille demandée (écran du présentateur, grille des diapositives).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import { positionLabel, type Slide } from "../lib/slides";
import type { PageInfo } from "../lib/second-window";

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
    if (cache.size > 120) {
      const [old, p] = cache.entries().next().value!;
      cache.delete(old);
      void p.then((u) => u?.startsWith("blob:") && URL.revokeObjectURL(u));
    }
  }
  return got;
}

/** Une page, dessinée quand elle approche de l'écran (`eager` : tout de suite). `children` : posé par-dessus (annotations). */
export function Page({ root, pg, width, eager, label, children }: { root: string; pg: PageInfo; width: number; eager?: boolean; label: string; children?: ReactNode }) {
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
      {children}
    </div>
  );
}

/** Toutes les diapositives en vignettes (touche G) : un clic y va. La vignette montre la dernière étape (tout le contenu). */
export function SlideGrid({ root, pages, slides, current, onPick, onClose }: {
  root: string; pages: PageInfo[]; slides: Slide[]; current: number; onPick: (page: number) => void; onClose: () => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" || e.key === "g" || e.key === "G") { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  const cur = slides.findIndex((s) => current >= s.first && current <= s.last);
  return (
    <div className="fixed inset-0 z-[120] overflow-auto bg-neutral-950 p-6" data-testid="slide-grid" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="mb-4 flex items-center text-neutral-300">
        <span className="text-lg">Toutes les diapositives</span>
        <span className="flex-1" />
        <span className="text-[12px] text-neutral-500">Cliquez sur une diapositive pour y aller · Échap ou G : fermer</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
        {slides.map((s, k) => {
          const pg = pages[s.last];
          if (!pg) return null;
          return (
            <button key={k} className={"rounded-lg p-2 text-left " + (k === cur ? "bg-sky-700/60 ring-2 ring-sky-400" : "hover:bg-neutral-800")}
              onClick={(e) => { e.stopPropagation(); onPick(s.first); }}>
              <Page root={root} pg={pg} width={224} label={`Page ${s.last + 1}`} />
              <div className="mt-1 flex text-[12px] text-neutral-400" data-no-i18n>
                <span>{positionLabel(slides, s.first).split(" · ")[0]}</span>
                <span className="flex-1" />
                {s.last > s.first && <span>{s.last - s.first + 1} ▸</span>}
                {pg.notes && <span className="ml-2 rounded bg-neutral-700 px-1 text-[10px] text-neutral-200" title={pg.notes}>notes</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
