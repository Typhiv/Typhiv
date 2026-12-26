// "Sort the slides" window: every slide as a thumbnail; drag to move, repeat, hide without deleting. Nothing is written before
// "Save": the order and the settings of each slide are prepared here, then the engine rewrites the text once.
import { useCallback, useEffect, useRef, useState } from "react";
import { cutSlide, readDeck, saveDeck, showSlide, trySlide } from "../actions";
import { layerOf } from "../actions/annotations";
import { api, errMsg, type DeckChange, type DeckSlide, type DeckSlot, type DeckView } from "../api";
import { currentLang, t } from "../i18n";
import { translateDiag } from "../lib/typst-errors";
import { isEmpty, parseLayer } from "../lib/annotations";
import { blockedBy, changesOf, fullSlides, ranks, isCopy, moveSlide, repeatSlide, sameOrder, slideNumber, startOrder, toggleSlide, withSettings, type Settings } from "../lib/deck";
import { pageInfos } from "../lib/second-window";
import { useStore } from "../store";
import { enterOf, transitionsOf } from "../lib/transitions";
import { Dialog, closeModal } from "./Dialog";
import { EffectSelect, TransitionSign } from "./TransitionSign";
import { Page } from "./PageImage";
import { Btn, cx } from "./ui";

const WIDTH = 190;

export function SlideSorter({ root }: { root: string }) {
  const compile = useStore((s) => s.projects[root]?.compile);
  const readOnly = useStore((s) => !!s.readOnly[root]);
  const prefs = useStore((s) => s.settings.prefs), everywhere = transitionsOf(prefs);
  const pages = compile?.pages ?? [];
  const [deck, setDeck] = useState<DeckView | null>(null);
  const [order, setOrder] = useState<DeckSlot[]>([]);
  const [past, setPast] = useState<{ order: DeckSlot[]; own: Settings }[]>([]);
  const [own, setOwn] = useState<Settings>({});
  const [chosen, setChosen] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState(false);
  const [drag, setDrag] = useState<{ from: number; to: number; x: number; y: number } | null>(null);
  const press = useRef<{ from: number; x: number; y: number } | null>(null);
  const settings = deck ? changesOf(deck.slides, own) : [];
  const dirty = !!deck && (!sameOrder(order, startOrder(deck.slides)) || settings.length > 0);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Read again after each compilation, as long as nothing is being prepared here.
  const hashes = pages.map((p) => p.hash).join();
  useEffect(() => {
    if (dirtyRef.current) return;
    let live = true;
    readDeck(root).then(
      (d) => { if (live) { setDeck(d); setOrder(startOrder(d.slides)); setOwn({}); setPast([]); setMessage(null); } },
      (e) => { if (live) setMessage(t(errMsg(e))); },
    );
    return () => { live = false; };
  }, [root, hashes]);
  useEffect(() => {
    if (!isEmpty(layerOf(root))) return setNotes(true);
    void api.annotationsRead(root).then((j) => setNotes(!!j && !isEmpty(parseLayer(j)))).catch(() => {});
  }, [root]);

  const change = useCallback((next: DeckSlot[]) => {
    if (!deck || next === order) return;
    const wall = blockedBy(next, deck.slides);
    if (wall) return setMessage(t("La diapositive « {title} » contient un réglage (#set, #let…) dont les suivantes dépendent : elle ne peut pas être cachée, et les autres ne peuvent pas passer devant ou derrière elle.", { title: wall.title }));
    setMessage(null);
    setPast((p) => [...p, { order, own }]);
    setOrder(next);
  }, [deck, order, own]);
  const adjust = (piece: number, what: Settings[number]) => {
    setMessage(null);
    setPast((p) => [...p, { order, own }]);
    setOwn({ ...own, [piece]: { ...own[piece], ...what } });
  };

  /** Place under the mouse: before or after the thumbnail it is over. */
  const placeAt = (x: number, y: number): number | null => {
    const card = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-slide-card]");
    if (!card) return null;
    const r = card.getBoundingClientRect(), k = Number(card.dataset.slideCard);
    return x < r.left + r.width / 2 ? k : k + 1;
  };
  const full = fullSlides(pages), infos = pageInfos(pages);
  const shown = order.filter((s) => !s.hidden).length;
  const save = async () => {
    if (!deck) return;
    setBusy(true);
    const error = await saveDeck(root, deck, order, settings);
    setBusy(false);
    if (error) setMessage(error); else closeModal();
  };
  const split = async (page: number) => { setBusy(true); await cutSlide(root, page); setBusy(false); };

  let number = 0;
  const open = deck && chosen !== null ? deck.slides[chosen] : undefined;
  return (
    <Dialog title={t("Trier les diapositives")} wide="full" onClose={() => { if (!dirty) closeModal(); else setMessage(t("L'ordre n'est pas enregistré : « Enregistrer » ou « Annuler ».")); }}>
      {deck && full.length > 0 && (
        <div className="mb-3 space-y-1 rounded border border-line bg-raise p-2 text-[12px]" data-testid="full-slides">
          {full.map((f) => (
            <div key={f.page} className="flex items-center gap-2">
              <span className="min-w-0 flex-1"><span className="text-warn">⚠</span> {f.kind === "overflow" ? t("Diapositive {n} : trop pleine, la fin passe sur une deuxième page.", { n: slideNumber(deck.slides, f.at) }) : t("Diapositive {n} : texte trop petit, illisible depuis le fond de la salle.", { n: slideNumber(deck.slides, f.at) })}</span>
              <Btn onClick={() => { closeModal(); showSlide(root, f.at); }} disabled={dirty}>Aller voir</Btn>
              {f.kind === "overflow" && !readOnly && <Btn disabled={busy || dirty} data-testid="cut-slide" onClick={() => void split(f.page)}>Couper en deux</Btn>}
            </div>
          ))}
        </div>
      )}
      <p className="mb-2 text-[12px] text-dim">Tirez une diapositive avec la souris pour la déplacer, cliquez dessus pour régler ses effets et l'ordre de ses points. Une diapositive cachée reste dans votre texte, en gris : elle n'est ni présentée ni exportée.</p>
      {notes && <p className="mb-2 text-[12px] text-warn">Vos annotations gardées sont liées au numéro de la page : elles ne suivent pas une diapositive déplacée.</p>}
      {message && <p className="mb-2 rounded border border-line bg-raise p-2 text-[12px]" role="status" data-no-i18n data-testid="sorter-message">{message}</p>}
      <div className="flex gap-3">
      <div className={cx("grid max-h-[56vh] min-w-0 flex-1 content-start gap-2 overflow-auto px-5 py-1", drag && "cursor-grabbing select-none")} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${WIDTH + 18}px, 1fr))` }} data-testid="slide-sorter"
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || (!drag && Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) < 6)) return;
          if (!drag) e.currentTarget.setPointerCapture(e.pointerId);
          setDrag({ from: p.from, to: placeAt(e.clientX, e.clientY) ?? drag?.to ?? p.from, x: e.clientX, y: e.clientY });
        }}
        onPointerUp={() => { const p = press.current; press.current = null; if (p && !drag) setChosen(order[p.from]!.piece); if (drag) change(moveSlide(order, drag.from, drag.to)); setDrag(null); }}
        onPointerCancel={() => { press.current = null; setDrag(null); }}>
        {deck && order.map((s, k) => {
          const d = withSettings(deck.slides[s.piece]!, own[s.piece]), effect = enterOf(everywhere, d), clicks = Math.max(1, ...ranks(d.points.map((p) => p.step))) - 1, pg = d.page !== null ? infos[d.page] : undefined;
          if (!s.hidden) number++;
          const name = d.title || t("Sans titre");
          const line = drag && drag.to !== drag.from && drag.to !== drag.from + 1 && (drag.to === k ? "left" : drag.to === order.length && k === order.length - 1 ? "right" : null);
          return (
            <div key={`${s.piece}-${isCopy(order, k) ? k : ""}`} data-slide-card={k} data-testid="slide-card" className={cx("relative rounded border border-line bg-pane p-2", !readOnly && "cursor-grab", drag?.from === k && "opacity-40", chosen === s.piece && "outline outline-2 outline-acc")} style={{ touchAction: "none" }}
              onPointerDown={(e) => { if (e.button === 0 && !readOnly && !(e.target as HTMLElement).closest("button, select")) press.current = { from: k, x: e.clientX, y: e.clientY }; }}>
              {!s.hidden && number > 1 && (effect !== "none" || !readOnly) && <TransitionSign effect={effect} own={d.enter} onPick={readOnly ? undefined : (enter) => adjust(s.piece, { enter })} className="absolute z-10" style={{ left: -19, top: 54 }} />}
              {line && <span className="absolute inset-y-0 w-1 rounded bg-acc" style={line === "left" ? { left: -7 } : { right: -7 }} data-testid="drop-line" />}
              <div className={cx("pointer-events-none", s.hidden && "opacity-35")}>
                {pg ? <Page root={root} pg={pg} width={WIDTH} label={name} />
                  : <div className="mx-auto grid place-items-center border border-dashed border-line p-2 text-center text-[12px] text-dim" style={{ width: WIDTH, height: (WIDTH * 9) / 16 }} data-no-i18n>{name}</div>}
              </div>
              <div className="mt-1 flex items-center gap-1 text-[12px]">
                <span className="w-5 text-dim" data-no-i18n>{s.hidden ? "–" : number}</span>
                <span className="min-w-0 flex-1 truncate" title={name} data-no-i18n>{name}</span>
                {clicks > 0 && <span className="shrink-0 rounded bg-raise px-1 text-[11px] text-dim" title={t("Nombre de clics pour tout faire apparaître")} data-testid="clicks" data-no-i18n>+{clicks}</span>}
                {d.settings && <span title={t("Contient un réglage pour les diapositives suivantes")}>⚙</span>}
              </div>
              {!readOnly && (
                <div className="mt-1 flex gap-1 text-[12px]">
                  <button className="rounded bg-raise px-1.5 hover:bg-line disabled:opacity-30" disabled={k === 0} title={t("Avancer d'une place")} aria-label={t("Avancer d'une place")} onClick={() => change(moveSlide(order, k, k - 1))}>◀</button>
                  <button className="rounded bg-raise px-1.5 hover:bg-line disabled:opacity-30" disabled={k === order.length - 1} title={t("Reculer d'une place")} aria-label={t("Reculer d'une place")} onClick={() => change(moveSlide(order, k, k + 2))}>▶</button>
                  <button className="rounded bg-raise px-1.5 hover:bg-line" title={t("Ses effets et l'ordre de ses points")} aria-label={t("Régler cette diapositive")} data-testid="open-slide" onClick={() => setChosen(s.piece)}>✨</button>
                  <span className="flex-1" />
                  {isCopy(order, k) ? <button className="rounded bg-raise px-1.5 hover:bg-line" onClick={() => change(order.filter((_, x) => x !== k))}>Enlever</button>
                    : <button className="rounded bg-raise px-1.5 hover:bg-line" title={t("Ajoute une copie juste après")} onClick={() => change(repeatSlide(order, k))}>Copier</button>}
                  <button className="rounded bg-raise px-1.5 hover:bg-line" onClick={() => change(toggleSlide(order, k))}>{s.hidden ? t("Montrer") : t("Cacher")}</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {open && deck && chosen !== null && <SlideSettings key={chosen} root={root} deck={deck} change={settings.find((c) => c.piece === chosen) ?? { piece: chosen }} slide={withSettings(open, own[chosen])} readOnly={readOnly} first={order.find((s) => !s.hidden)?.piece === chosen} onChange={(what) => adjust(chosen, what)} onClose={() => setChosen(null)} />}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex-1 text-[11px] text-dim">{deck && t("{n} diapositives présentées, {h} cachées", { n: shown, h: order.length - shown })}</span>
        <Btn disabled={!past.length} onClick={() => { setOrder(past.at(-1)!.order); setOwn(past.at(-1)!.own); setPast(past.slice(0, -1)); setMessage(null); }}>↶ Revenir</Btn>
        <Btn onClick={closeModal}>{dirty ? t("Annuler") : t("Fermer")}</Btn>
        {!readOnly && <Btn kind="primary" disabled={!dirty || busy || shown === 0} data-testid="sorter-save" onClick={() => void save()}>Enregistrer</Btn>}
      </div>
    </Dialog>
  );
}

const KINDS: Record<string, string> = { image: "Image", video: "Vidéo", table: "Tableau", chart: "Graphique", formula: "Formule", drawing: "Dessin" };

/** The slide at this click, with the settings being prepared: compiled in memory, nothing is written. */
function ClickPreview({ root, deck, change, click }: { root: string; deck: DeckView; change: DeckChange; click: number }) {
  const [url, setUrl] = useState<string | null>(null), [failed, setFailed] = useState<string | null>(null);
  const kept = useRef<string | null>(null);
  const free = () => { if (kept.current?.startsWith("blob:")) URL.revokeObjectURL(kept.current); };
  useEffect(() => free, []);
  const key = JSON.stringify(change.steps ?? null);
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      trySlide(root, deck, { piece: change.piece, steps: change.steps }, click).then((v) => {
        if (!live || !v) return;
        if (v.error) return setFailed(translateDiag(v.error.message, currentLang()).text);
        setFailed(null);
        const next = v.image ? (v.image.kind === "svg" ? URL.createObjectURL(new Blob([v.image.data], { type: "image/svg+xml" })) : v.image.data) : null;
        free();
        kept.current = next;
        setUrl(next);
      }).catch((e) => live && setFailed(t(errMsg(e))));
    }, 200);
    return () => { live = false; clearTimeout(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, deck, change.piece, key, click]);
  if (failed) return <p className="text-warn" role="status" data-no-i18n>{failed}</p>;
  return <div className="grid aspect-video place-items-center overflow-hidden rounded border border-line bg-white" data-testid="click-preview">{url && <img src={url} alt="" className="max-h-full max-w-full" />}</div>;
}

/** Settings of one slide: how it arrives, and at which click each of its points appears. */
function SlideSettings({ root, deck, change, slide, readOnly, first, onChange, onClose }: { root: string; deck: DeckView; change: DeckChange; slide: DeckSlide; readOnly: boolean; first: boolean; onChange: (what: Settings[number]) => void; onClose: () => void }) {
  const steps = ranks(slide.points.map((p) => p.step)), last = Math.max(1, ...steps);
  const title = (n: number) => (n === 1 ? t("Dès le début") : t("Clic {n}", { n: n - 1 }));
  const [at, setAt] = useState(1);
  const now = Math.min(at, last);
  return (
    <aside className="max-h-[56vh] w-72 shrink-0 space-y-3 overflow-auto rounded border border-line bg-pane p-3 text-[12px]" data-testid="slide-settings">
      <div className="flex items-start gap-2">
        <b className="min-w-0 flex-1 break-words" data-no-i18n>{slide.title || t("Sans titre")}</b>
        <button className="text-dim hover:text-fg" aria-label={t("Fermer")} title={t("Fermer")} onClick={onClose}>✕</button>
      </div>
      <fieldset disabled={readOnly} className="space-y-3">
        {!first && <label className="block space-y-1"><span className="text-dim">Arrivée de cette diapositive</span>
          <EffectSelect className="w-full px-1.5 py-1" value={slide.enter} label={t("Arrivée de cette diapositive")} testId="slide-enter" onChange={(enter) => onChange({ enter })} /></label>}
        {!slide.why && last > 1 && <ClickPreview root={root} deck={deck} change={change} click={now - 1} />}
        {!slide.why && last > 1 && (
          <div className="flex items-center gap-1" data-testid="click-walk">
            <button type="button" className="rounded bg-raise px-1.5 hover:bg-line disabled:opacity-30" disabled={now === 1} aria-label={t("Clic précédent")} title={t("Clic précédent")} onClick={() => setAt(now - 1)}>◀</button>
            <span className="flex-1 text-center text-dim">{title(now)}</span>
            <button type="button" className="rounded bg-raise px-1.5 hover:bg-line disabled:opacity-30" disabled={now === last} aria-label={t("Clic suivant")} title={t("Clic suivant")} onClick={() => setAt(now + 1)}>▶</button>
          </div>
        )}
        {slide.why ? <p className="text-dim" data-testid="points-why">{t(slide.why)}</p> : (
          <>
            <label className="block space-y-1"><span className="text-dim">Effet de ses points</span>
              <EffectSelect className="w-full px-1.5 py-1" value={slide.reveal} label={t("Effet de ses points")} testId="slide-reveal" onChange={(reveal) => onChange({ reveal })} /></label>
            <div className="flex gap-1">
              <Btn data-testid="one-by-one" title={t("Le titre d'abord, puis un point à chaque clic")} onClick={() => onChange({ steps: steps.map((_, k) => k + 2) })}>Un par un</Btn>
              <Btn data-testid="all-at-once" disabled={last === 1} onClick={() => onChange({ steps: steps.map(() => 1) })}>Tout d'un coup</Btn>
            </div>
            <ol className="space-y-1">
              {slide.points.map((p, k) => { const name = p.title || t(KINDS[p.kind ?? ""] ?? "Dessin"); return (
                <li key={k} className="flex items-center gap-2 rounded bg-raise p-1.5" data-testid="slide-point">
                  <select className="w-28 shrink-0 px-1 py-0.5" value={steps[k]} aria-label={t("Quand apparaît : {name}", { name })} onChange={(e) => { setAt(Number(e.target.value)); onChange({ steps: steps.map((s, i) => (i === k ? Number(e.target.value) : s)) }); }}>
                    {Array.from({ length: Math.min(last + 1, slide.points.length + 1) }, (_, i) => <option key={i} value={i + 1}>{title(i + 1)}</option>)}
                  </select>
                  <span className={cx("line-clamp-2 min-w-0 flex-1 break-words", !p.title && "italic text-dim")} title={name} data-no-i18n>{name}</span>
                </li>
              ); })}
            </ol>
            <p className="text-[11px] text-dim">Deux points au même clic apparaissent ensemble.</p>
          </>
        )}
      </fieldset>
    </aside>
  );
}
