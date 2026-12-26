// "Theme" window: ready-made themes on the left, one's own presentation with the theme on the right (compiled in memory).
import { useEffect, useRef, useState } from "react";
import { setTheme, textOf, tryTheme } from "../actions";
import { api, errMsg, type ProposalView, type ThemeChoice } from "../api";
import { currentLang, t } from "../i18n";
import { choiceOf, firstFooter, FOOTERS, readTheme, THEMES, TITLE_SIZE, TITLE_STYLES, type ThemeDef } from "../lib/themes";
import { shownPage, slideAt, slidesOf } from "../lib/slides";
import { translateDiag } from "../lib/typst-errors";
import { getProject } from "../store";
import { compileTarget } from "../actions";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

function Card({ d, on, pick }: { d: ThemeDef; on: boolean; pick: () => void }) {
  const band = d.titles === "bandeau";
  return (
    <button data-testid={`theme-${d.id}`} aria-pressed={on} onClick={pick} className={cx("rounded border p-1 text-left hover:border-acc", on ? "border-acc ring-2 ring-acc/50" : "border-line")}>
      <span aria-hidden className="flex aspect-[16/9] flex-col gap-1 overflow-hidden rounded p-2" style={{ background: d.background, color: d.ink, alignItems: d.titles === "centre" ? "center" : "stretch" }}>
        <span className="text-[13px] font-bold leading-tight" style={{ color: band ? "#fff" : d.accent, background: band ? d.accent : undefined, borderRadius: band ? 3 : 0, padding: band ? "1px 5px" : 0, borderBottom: d.titles === "trait" ? `2px solid ${d.accent}` : undefined }} data-no-i18n>Aa</span>
        <span className="block h-1 w-3/4 rounded" style={{ background: d.ink, opacity: 0.55 }} />
        <span className="block h-1 w-1/2 rounded" style={{ background: d.ink, opacity: 0.55 }} />
      </span>
      <span className="mt-1 block truncate text-[12px]">{d.label}</span>
    </button>
  );
}

function Color({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return <label className="flex items-center gap-2 text-[12px]"><span className="flex-1">{t(label)}</span><input type="color" aria-label={t(label)} className="h-7 w-16 rounded border border-line bg-pane" value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

export function ThemePicker({ root }: { root: string }) {
  const [fonts, setFonts] = useState<string[]>([]);
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  const [had, setHad] = useState(false);
  const [at, setAt] = useState(0);
  const [view, setView] = useState<{ choice: ThemeChoice; page: ProposalView; url: string | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = useRef<string | null>(null);
  const free = () => { if (url.current?.startsWith("blob:")) URL.revokeObjectURL(url.current); url.current = null; };
  useEffect(() => free, []);

  // The theme already there is shown as it is, with the settings changed by hand.
  useEffect(() => {
    let live = true;
    void (async () => {
      const list = await api.listFonts(root).then((l) => (l ?? []).map((x) => x[0]), () => [] as string[]);
      const p = getProject(root), main = p && compileTarget(p);
      const text = (main && (await textOf(root, main))) || "";
      const file = /#import "\/?(theme(?:-presentation)?\.typ)": theme/.exec(text)?.[1];
      const now = file ? readTheme((await textOf(root, file)) ?? "") : null;
      if (!live) return;
      setFonts(list);
      setHad(!!now);
      setChoice(now ?? choiceOf(THEMES[0]!, list, { footer: firstFooter(text), size: null, title_size: TITLE_SIZE }));
      // The second slide shows headings and text; the first one is often a cover.
      const slides = slidesOf(p?.compile.pages ?? []);
      if (slides.length > 1) setAt(1);
    })();
    return () => { live = false; };
  }, [root]);

  const pages = getProject(root)?.compile.pages ?? [], slides = slidesOf(pages);
  const page = slides[at] ? shownPage(pages, slides[at]!.first + 1) : 1;
  useEffect(() => {
    if (!choice) return;
    let live = true;
    const id = setTimeout(() => {
      tryTheme(root, choice, page).then((v) => {
        if (!live || !v) return;
        setFailed(null);
        if (v.error) return setView((old) => ({ choice, page: v, url: old?.url ?? null }));
        const next = v.image ? (v.image.kind === "svg" ? URL.createObjectURL(new Blob([v.image.data], { type: "image/svg+xml" })) : v.image.data) : null;
        free();
        url.current = next;
        setView({ choice, page: v, url: next });
      }).catch((e) => live && setFailed(t(errMsg(e))));
    }, 150);
    return () => { live = false; clearTimeout(id); };
  }, [root, choice, page]);

  const set = (o: Partial<ThemeChoice>) => setChoice((c) => (c ? { ...c, ...o } : c));
  const error = failed ?? (view?.page.error ? translateDiag(view.page.error.message, currentLang()).text : null);
  const ok = !!choice && view?.choice === choice && !error;
  const more = view && !error && slides.length > 0 && view.page.total > pages.length;
  const apply = async (c: ThemeChoice | null) => { setBusy(true); const done = await setTheme(root, c); setBusy(false); if (done) closeModal(); };
  return (
    <Dialog title={t("Thème de la présentation")} wide="full">
      <div className="grid h-[66vh] min-h-[420px] grid-cols-[minmax(280px,34%)_1fr] gap-3" data-testid="theme-picker">
        <div className="min-w-0 space-y-3 overflow-auto pr-2">
          <div className="grid grid-cols-2 gap-2">
            {THEMES.map((d) => <Card key={d.id} d={d} on={!!choice && d.accent === choice.accent && d.background === choice.background} pick={() => choice && setChoice(choiceOf(d, fonts, choice))} />)}
          </div>
          {choice && <>
            <Color label="Couleur des titres" value={choice.accent} onChange={(accent) => set({ accent })} />
            <Color label="Couleur du fond" value={choice.background} onChange={(background) => set({ background })} />
            <Color label="Couleur du texte" value={choice.ink} onChange={(ink) => set({ ink })} />
            <label className="flex items-center gap-2 text-[12px]"><span className="flex-1">Titres</span>
              <select className="w-40 px-1.5 py-1" value={choice.titles} onChange={(e) => set({ titles: e.target.value as ThemeChoice["titles"] })}>{TITLE_STYLES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
            <label className="flex items-center gap-2 text-[12px]"><span className="flex-1">Bas de page</span>
              <select className="w-40 px-1.5 py-1" value={choice.footer} onChange={(e) => set({ footer: e.target.value as ThemeChoice["footer"] })}>{FOOTERS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
            <label className="flex items-center gap-2 text-[12px]"><span className="flex-1">Police</span>
              <select className="w-40 px-1.5 py-1" value={choice.font ?? ""} onChange={(e) => set({ font: e.target.value || null })}>
                <option value="">{t("Celle du document")}</option>
                {[...new Set([...(choice.font ? [choice.font] : []), ...fonts])].map((f) => <option key={f} value={f} data-no-i18n>{f}</option>)}
              </select></label>
          </>}
        </div>
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="grid min-h-0 flex-1 place-items-center overflow-hidden rounded border border-line bg-pane p-2">
            {view?.url ? <img src={view.url} alt={t("Votre présentation avec ce thème")} data-testid="theme-page" className={cx("max-h-full max-w-full bg-white object-contain shadow", !ok && "opacity-60")} />
              : !error && <span className="text-[12px] text-dim">Préparation du rendu…</span>}
          </div>
          <div className="flex items-center justify-center gap-2 text-[12px]">
            <Btn disabled={at <= 0} aria-label={t("Diapositive précédente")} onClick={() => setAt(at - 1)}>◀</Btn>
            <span data-no-i18n className="tabular-nums">{slides.length ? slideAt(slides, slides[at]?.first ?? 0) + 1 : 1} / {Math.max(1, slides.length)}</span>
            <Btn disabled={at >= slides.length - 1} aria-label={t("Diapositive suivante")} onClick={() => setAt(at + 1)}>▶</Btn>
          </div>
          {error ? <p className="text-[12px] text-bad" data-no-i18n>{error}</p>
            : more ? <p className="text-[12px] text-warn">Avec ce thème, une diapositive ne tient plus sur sa page : choisissez une autre police ou d'autres titres, ou coupez-la ensuite.</p>
            : <p className="text-[11px] text-dim">C'est votre présentation. Les couleurs que vous avez écrites vous-même dans une diapositive restent.</p>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex-1 text-[11px] text-dim">Tout est réuni dans un petit fichier du projet (theme.typ), avec un réglage par ligne.</span>
        {had && <Btn disabled={busy} data-testid="theme-remove" onClick={() => void apply(null)}>Retirer le thème</Btn>}
        <Btn onClick={closeModal}>Annuler</Btn>
        <Btn kind="primary" disabled={!ok || busy} data-testid="theme-apply" onClick={() => void apply(choice)}>Utiliser ce thème</Btn>
      </div>
    </Dialog>
  );
}
