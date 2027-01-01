// "Compare in pictures": the pages of two versions face to face, the rewritten words in colour (asked by the user on
// 31 Dec 2026). Nothing is changed in the project.
import { useEffect, useMemo, useRef, useState } from "react";
import { compareInPictures, versionChoices } from "../actions";
import { api, errMsg, type Area, type VisualDiff } from "../api";
import { currentLang, t } from "../i18n";
import { translateDiag } from "../lib/typst-errors";
import { choices, counts, identical, nextRow, shownRows, type VersionChoice } from "../lib/visual-diff";
import { getProject, useStore } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx, Working } from "./ui";

const when = (time: number) => new Date(time).toLocaleString(currentLang(), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** A page, drawn only once it comes near the visible part. */
function Sheet({ root, old, page, ratio, areas, whole }: { root: string; old: boolean; page: number; ratio: number; areas: Area[]; /** page added or removed */ whole: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true, made: string | null = null;
    const load = () => void api.comparedPage(root, old, page, 1200).then((p) => {
      if (!live || !p) return;
      if (p.kind === "svg") made = URL.createObjectURL(new Blob([p.data], { type: "image/svg+xml" }));
      setUrl(made ?? p.data);
    }).catch(() => {});
    const seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { seen.disconnect(); load(); } }, { rootMargin: "600px" });
    if (box.current) seen.observe(box.current);
    return () => { live = false; seen.disconnect(); if (made) URL.revokeObjectURL(made); };
  }, [root, old, page]);
  const colour = old ? "bg-bad/25 outline-bad/60" : "bg-ok/25 outline-ok/60";
  return (
    <figure className="min-w-0">
      <div ref={box} className={cx("relative w-full overflow-hidden rounded bg-white shadow", whole && (old ? "ring-2 ring-bad" : "ring-2 ring-ok"))} style={{ aspectRatio: String(ratio) }} data-testid={old ? "old-page" : "new-page"}>
        {url && <img src={url} alt="" className="absolute inset-0 h-full w-full" draggable={false} />}
        {areas.map((a, k) => <span key={k} className={cx("absolute rounded-sm outline outline-1", colour)} style={{ left: `${a[0] * 100}%`, top: `${a[1] * 100}%`, width: `${a[2] * 100}%`, height: `${a[3] * 100}%` }} />)}
      </div>
      <figcaption className="mt-0.5 text-center text-[11px] text-dim">{t("Page {n}", { n: page + 1 })}</figcaption>
    </figure>
  );
}

export function VisualDiffModal({ root, a: a0, b: b0 }: { root: string; a: string; b: string }) {
  const [a, setA] = useState(a0), [b, setB] = useState(b0);
  const [list, setList] = useState<VersionChoice[]>(() => choices(getProject(root)?.log ?? [], [])); // known at once, completed below
  const [got, setGot] = useState<VisualDiff | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [at, setAt] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => { let live = true; void versionChoices(root).then((l) => { if (live) setList(l); }); return () => { live = false; }; }, [root]);
  useEffect(() => {
    let live = true;
    setGot(null); setFailed(null); setAt(0);
    scroller.current?.scrollTo({ top: 0 });
    compareInPictures(root, a, b).then((d) => { if (live) setGot(d); else void api.compareClose(); }, (e) => { if (live) setFailed(t(errMsg(e))); });
    return () => { live = false; };
  }, [root, a, b]);
  useEffect(() => () => { void api.compareClose().catch(() => {}); }, []); // the documents leave the memory

  const rows = useMemo(() => (got ? shownRows(got.rows, all) : []), [got, all]);
  const n = useMemo(() => counts(got?.rows ?? []), [got]);
  const go = (step: 1 | -1) => {
    const k = nextRow(at, step, rows.length);
    setAt(k);
    scroller.current?.querySelector(`[data-row="${k}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const name = (v: VersionChoice) => `${when(v.time)} · ${v.title || t("Sauvegarde automatique")}`;
  const options = (other: string) => <>
    {list.filter((v) => v.key !== other).map((v) => <option key={v.key} value={v.key}>{name(v)}</option>)}
  </>;
  const said = [
    n.changed && (n.changed > 1 ? t("{n} pages modifiées", { n: n.changed }) : t("1 page modifiée")),
    n.added && (n.added > 1 ? t("{n} pages ajoutées", { n: n.added }) : t("1 page ajoutée")),
    n.removed && (n.removed > 1 ? t("{n} pages supprimées", { n: n.removed }) : t("1 page supprimée")),
    n.moved && (n.moved > 1 ? t("{n} pages où seule la mise en page a bougé", { n: n.moved }) : t("1 page où seule la mise en page a bougé")),
  ].filter(Boolean).join(" · ");
  const why = got?.error ? translateDiag(got.error.message, currentLang()).text : "";
  return (
    <Dialog title={t("Comparer deux versions en images")} wide="full">
      <div data-testid="visual-diff">
        <div className="mb-2 grid grid-cols-2 gap-4 text-[12px]">
          <label className="flex items-center gap-1"><span className="shrink-0 text-dim">{t("Avant : ")}</span>
            <select value={a} onChange={(e) => setA(e.target.value)} className="min-w-0 flex-1 px-1 py-0.5" data-no-i18n>{options(b)}</select></label>
          <label className="flex items-center gap-1"><span className="shrink-0 text-dim">{t("Après : ")}</span>
            <select value={b} onChange={(e) => setB(e.target.value)} className="min-w-0 flex-1 px-1 py-0.5" data-no-i18n>
              <option value="">{t("Aujourd'hui (avec vos modifications en cours)")}</option>{options(a)}</select></label>
        </div>
        <div className="mb-2 flex min-h-7 flex-wrap items-center gap-2 text-[12px]">
          {got && !got.broken && !identical(got) && <>
            <span className="rounded bg-bad/25 px-1.5">{t("Rouge : enlevé")}</span><span className="rounded bg-ok/25 px-1.5">{t("Vert : ajouté")}</span>
            <span className="text-dim" data-testid="visual-diff-summary">{said}</span>
            <span className="flex-1" />
            {(all || rows.length < got.rows.length) && <label className="flex items-center gap-1"><input type="checkbox" checked={all} onChange={(e) => { setAll(e.target.checked); setAt(0); }} />{t("Toutes les pages")}</label>}
            {rows.length > 1 && <><Btn disabled={at === 0} onClick={() => go(-1)}>{t("↑ Précédente")}</Btn><Btn disabled={at >= rows.length - 1} onClick={() => go(1)}>{t("↓ Suivante")}</Btn></>}
          </>}
        </div>
        <div ref={scroller} className="max-h-[60vh] min-h-32 overflow-auto rounded bg-bg p-3">
          {failed && <p className="text-dim">{failed}</p>}
          {!got && !failed && <Working key={a + b} text={t("Je dessine les deux versions…")} />}
          {got?.broken && <p className="text-dim">{got.broken === "old" ? t("La version d'avant contient une erreur, elle ne peut pas être dessinée : {err}", { err: why }) : t("La version d'après contient une erreur, elle ne peut pas être dessinée : {err}", { err: why })}</p>}
          {got && !got.broken && identical(got) && !all && <p className="text-dim">{t("Les deux versions donnent exactement les mêmes pages.")}</p>}
          {got && rows.map((r, k) => (
            <div key={`${r.old}-${r.new}`} data-row={k} className="mb-4 grid grid-cols-2 gap-4">
              {r.old !== null ? <Sheet root={root} old page={r.old} ratio={got.oldRatios[r.old] ?? 1} areas={r.oldAreas} whole={r.new === null} />
                : <div className="grid place-items-center rounded border border-dashed border-line text-[12px] text-dim">{t("Cette page n'existait pas")}</div>}
              {r.new !== null ? <Sheet root={root} old={false} page={r.new} ratio={got.newRatios[r.new] ?? 1} areas={r.newAreas} whole={r.old === null} />
                : <div className="grid place-items-center rounded border border-dashed border-line text-[12px] text-dim">{t("Cette page a été supprimée")}</div>}
            </div>
          ))}
        </div>
        <div className="mt-3 flex justify-between">
          {a.startsWith("git:") && !b.startsWith("backup:") ? <Btn onClick={() => useStore.setState({ modal: { type: "compare", root, a: a.slice(4), b: b.replace(/^git:/, "") } })}>{t("Voir plutôt le texte des fichiers")}</Btn> : <span />}
          <Btn onClick={closeModal}>{t("Fermer")}</Btn>
        </div>
      </div>
    </Dialog>
  );
}
