// Picture of the page with an AI suggestion applied, shown on hover.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { closePeek, holdPeek, peekProposal, proposalView, type Shown } from "../actions";
import { errMsg } from "../api";
import { currentLang, t } from "../i18n";
import { translateDiag } from "../lib/typst-errors";
import { useStore } from "../store";
import { Btn } from "./ui";

/** Where to place the image: right of the passage, otherwise left, otherwise on the side (above, below) with the most room. */
export function placePeek(box: { left: number; right: number; top: number; bottom: number }, page: { width: number; height: number }, win: { w: number; h: number }) {
  const GAP = 8, HEAD = 64; // title and caption
  const fit = (w: number, h: number) => { const k = Math.min(w / page.width, (h - HEAD) / page.height); return { w: Math.max(0, page.width * k), h: Math.max(0, page.height * k) }; };
  const clampY = (h: number) => Math.max(GAP, Math.min(box.top, win.h - h - HEAD - GAP));
  const sides = [
    (() => { const s = fit(win.w - box.right - 2 * GAP, win.h - 2 * GAP); return { ...s, left: box.right + GAP, top: clampY(s.h) }; })(),
    (() => { const s = fit(box.left - 2 * GAP, win.h - 2 * GAP); return { ...s, left: box.left - s.w - GAP, top: clampY(s.h) }; })(),
    (() => { const s = fit(win.w - 2 * GAP, win.h - box.bottom - 2 * GAP); return { ...s, left: Math.max(GAP, Math.min(box.left, win.w - s.w - GAP)), top: box.bottom + GAP }; })(),
    (() => { const s = fit(win.w - 2 * GAP, box.top - 2 * GAP); return { ...s, left: Math.max(GAP, Math.min(box.left, win.w - s.w - GAP)), top: Math.max(GAP, box.top - s.h - HEAD - GAP) }; })(),
  ];
  const right = sides[0]!;
  // On the right, the image covers the current preview: easy to compare without hiding any text. Elsewhere only if it would be tiny
  // there.
  return right.w >= Math.min(360, page.width) ? right : sides.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
}

export function ProposalPeek() {
  const peek = useStore((s) => s.proposalPeek);
  const modal = useStore((s) => s.modal);
  const active = useStore((s) => (peek ? s.projects[peek.root]?.active : null));
  const rev = useStore((s) => (peek ? s.projects[peek.root]?.compile.pages : null));
  const [page, setPage] = useState<number | null>(null);
  const [got, setGot] = useState<{ key: string; view: Shown; url: string | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const url = useRef<string | null>(null);
  const key = peek?.key ?? null;
  useLayoutEffect(() => { setPage(null); setGot(null); setFailed(null); }, [key]);
  useEffect(() => {
    if (!peek) return;
    let live = true;
    const wait = setTimeout(() => live && setSlow(true), 300);
    proposalView(peek.root, peek.file, peek.key, page).then((view) => {
      if (!live) return;
      if (!view) return closePeek();
      const next = view.image ? (view.image.kind === "svg" ? URL.createObjectURL(new Blob([view.image.data], { type: "image/svg+xml" })) : view.image.data) : null;
      if (url.current?.startsWith("blob:")) URL.revokeObjectURL(url.current);
      url.current = next;
      setFailed(null);
      setGot({ key: peek.key, view, url: next });
    }).catch((e) => live && setFailed(errMsg(e))).finally(() => { clearTimeout(wait); if (live) setSlow(false); });
    return () => { live = false; clearTimeout(wait); };
  }, [peek?.root, peek?.file, key, page, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url.current?.startsWith("blob:")) URL.revokeObjectURL(url.current); }, []);
  // Closed with the suggestion, a scroll (it would no longer be next to it), Esc or another tab.
  useEffect(() => {
    if (!peek) return;
    if (modal || active !== peek.file) return closePeek();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); closePeek(); } };
    const roll = (e: Event) => { if (!peek.pinned && !(e.target as Element).closest?.("[data-proposal-peek]")) closePeek(); };
    window.addEventListener("keydown", esc, true);
    window.addEventListener("scroll", roll, true);
    return () => { window.removeEventListener("keydown", esc, true); window.removeEventListener("scroll", roll, true); };
  }, [peek, modal, active]);
  if (!peek) return null;
  const view = got?.key === peek.key ? got.view : null;
  const error = failed ?? (view?.error ? translateDiag(view.error.message, currentLang()).text : null);
  if (!view && !error && !slow) return null;
  const size = view?.width ? { width: view.width, height: view.height } : { width: 420, height: 60 };
  const at = placePeek(peek.box, size, { w: window.innerWidth, h: window.innerHeight });
  const pages = view ? (view.changed.length ? view.changed : [view.page]) : [];
  const go = (d: 1 | -1) => { const l = [...new Set([...pages, view!.page])].sort((a, b) => a - b); return l[l.indexOf(view!.page) + d]; };
  const step = (d: 1 | -1, label: string, sign: string) => <Btn disabled={go(d) === undefined} aria-label={t(label)} title={label} onClick={() => setPage(go(d)!)}>{sign}</Btn>;
  return (
    <div data-proposal-peek data-testid="proposal-peek" className="fixed z-40 overflow-hidden rounded-lg border-2 border-ok bg-raise shadow-2xl" style={{ left: at.left, top: at.top, width: error ? 420 : Math.max(at.w, 260) }}
      onMouseEnter={holdPeek} onMouseLeave={(e) => { if (!peek.pinned) peekProposal(peek.root, peek.file, null, e.currentTarget, false); }}>
      <div className="flex items-center gap-2 px-2 py-1 text-[12px]">
        <span className="min-w-0 flex-1 truncate font-medium">{t("Si vous acceptez")}{view && !error ? ` · ${t("page {n} sur {total}", { n: view.page, total: view.total })}` : ""}</span>
        {view && !error && pages.length > 1 && <>{step(-1, "Page changée précédente", "‹")}{step(1, "Page changée suivante", "›")}</>}
        {peek.pinned && <Btn aria-label={t("Fermer")} onClick={closePeek}>✕</Btn>}
      </div>
      {error ? <p className="px-2 pb-2 text-[12px] text-bad">{t("Pas de rendu : avec cette modification, le document ne compile pas.")} <span data-no-i18n>{error}</span></p>
        : view && got?.url ? <img src={got.url} alt={t("Rendu de la page avec cette modification")} className="block bg-white" style={{ width: at.w, height: at.h }} />
        : <p className="px-2 pb-2 text-[12px] text-dim">{t("Préparation du rendu…")}</p>}
      {view && !error && <p className="truncate px-2 py-1 text-[11px] text-dim">{view.together ? t("Avec les autres propositions en attente : seule, elle ne compile pas.")
        : view.changed.length > 1 ? t("{n} pages changent.", { n: view.changed.length }) : view.changed.length === 1 ? t("Une seule page change.") : t("Rien n'est encore modifié dans votre document.")}</p>}
    </div>
  );
}
