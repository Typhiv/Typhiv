// "Text box" window: size, position, background, border and dimensions already filled in. The preview is the real page of the
// document, compiled in memory with the box (nothing is written); the box is dragged with the mouse to place it.
import { useEffect, useRef, useState } from "react";
import { insertTextBox, tryTextBox } from "../actions";
import { errMsg, type ProposalView } from "../api";
import { currentLang, t } from "../i18n";
import { editors } from "../lib/bridge";
import { TEXT_BOX, textBoxCode, type TextBox } from "../lib/text-box";
import { translateDiag } from "../lib/typst-errors";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

const PT_PER_CM = 72 / 2.54;

function Num({ label, unit, value, step, min, onChange, disabled }: { label: string; unit: string; value: number | null; step: number; min?: number; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <label className={cx("flex items-center gap-1.5 text-[12px]", disabled && "opacity-50")}>
      <span className="min-w-0 flex-1">{t(label)}</span>
      <input type="number" className="w-16 rounded border border-line bg-pane px-1.5 py-1 text-right" value={value ?? ""} step={step} min={min} disabled={disabled}
        onChange={(e) => { const n = e.target.valueAsNumber; if (Number.isFinite(n)) onChange(n); }} />
      <span className="w-5 text-dim" data-no-i18n>{unit}</span>
    </label>
  );
}

function Colour({ label, value, fallback, onChange }: { label: string; value: string | null; fallback: string; onChange: (c: string | null) => void }) {
  return (
    <div className="flex items-center gap-1.5 text-[12px]">
      <label className="flex min-w-0 flex-1 items-center gap-1.5"><input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? fallback : null)} /><span>{t(label)}</span></label>
      <input type="color" aria-label={t(label)} className="h-7 w-16 rounded border border-line bg-pane" disabled={value === null} value={value ?? fallback} onChange={(e) => onChange(e.target.value)} />
      <span className="w-5" />
    </div>
  );
}

export function TextBoxPicker({ root }: { root: string }) {
  const [b, setB] = useState<TextBox>(() => ({ ...TEXT_BOX, text: editors[root]?.around().selected ?? "" }));
  const [view, setView] = useState<{ code: string; page: ProposalView; url: string | null } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const url = useRef<string | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number; k: number } | null>(null);
  const set = (o: Partial<TextBox>) => setB((old) => ({ ...old, ...o }));
  const code = textBoxCode(b);
  const free = () => { if (url.current?.startsWith("blob:")) URL.revokeObjectURL(url.current); url.current = null; };
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => {
      tryTextBox(root, code).then((page) => {
        if (!live || !page) return;
        setFailed(null);
        // Error while typing: the last good picture stays.
        if (page.error) return setView((old) => ({ code, page, url: old?.url ?? null }));
        const next = page.image ? (page.image.kind === "svg" ? URL.createObjectURL(new Blob([page.image.data], { type: "image/svg+xml" })) : page.image.data) : null;
        free();
        url.current = next;
        setView({ code, page, url: next });
      }).catch((e) => live && setFailed(errMsg(e)));
    }, 200);
    return () => { live = false; clearTimeout(id); };
  }, [root, code]);
  useEffect(() => free, []);
  const error = failed ?? (view?.page.error ? translateDiag(view.page.error.message, currentLang()).text : null);
  const ok = !!view && view.code === code && !error;
  const round = (n: number) => Math.round(n * 10) / 10;

  return (
    <Dialog title={t("Bloc de texte")} wide="full">
      <div className="grid h-[68vh] min-h-[420px] grid-cols-[minmax(270px,34%)_1fr] gap-3" data-testid="text-box">
        <div className="flex min-w-0 flex-col gap-2 overflow-auto pr-2">
          <textarea aria-label={t("Texte")} data-writing className="min-h-20 resize-y rounded border border-line bg-pane p-2 text-[13px]" placeholder={t("Votre texte")} value={b.text} onChange={(e) => set({ text: e.target.value })} />
          <Num label="Taille du texte" unit="pt" value={b.size} step={1} min={1} onChange={(size) => set({ size })} />
          <div className="flex items-center gap-1.5 text-[12px]"><span className="flex-1">Couleur du texte</span><input type="color" aria-label={t("Couleur du texte")} className="h-7 w-16 rounded border border-line bg-pane" value={b.color} onChange={(e) => set({ color: e.target.value })} /><span className="w-5" /></div>
          <hr className="border-line" />
          <label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={b.placed} onChange={(e) => set({ placed: e.target.checked })} /><span>Placer à un endroit précis de la page</span></label>
          <Num label="Vers la droite" unit="cm" value={b.x} step={0.5} disabled={!b.placed} onChange={(x) => set({ x })} />
          <Num label="Vers le bas" unit="cm" value={b.y} step={0.5} disabled={!b.placed} onChange={(y) => set({ y })} />
          <hr className="border-line" />
          <Num label="Largeur" unit="cm" value={b.width} step={0.5} min={0.5} onChange={(width) => set({ width })} />
          <Num label="Hauteur" unit="cm" value={b.height} step={0.5} min={0.5} disabled={b.height === null} onChange={(height) => set({ height })} />
          <label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={b.height === null} onChange={(e) => set({ height: e.target.checked ? null : 3 })} /><span>Hauteur selon le texte</span></label>
          <hr className="border-line" />
          <Colour label="Fond" value={b.fill} fallback={TEXT_BOX.fill!} onChange={(fill) => set({ fill })} />
          <Colour label="Bordure" value={b.border} fallback={TEXT_BOX.border!} onChange={(border) => set({ border })} />
          <Num label="Épaisseur de la bordure" unit="pt" value={b.thick} step={0.5} min={0.1} disabled={b.border === null} onChange={(thick) => set({ thick })} />
          <Num label="Coins arrondis" unit="pt" value={b.radius} step={1} min={0} onChange={(radius) => set({ radius })} />
          <Num label="Espace autour du texte" unit="pt" value={b.inset} step={1} min={0} onChange={(inset) => set({ inset })} />
        </div>
        <div className="flex min-h-0 min-w-0 flex-col gap-1">
          <div className="grid min-h-0 flex-1 place-items-center overflow-hidden rounded border border-line bg-pane p-2">
            {view?.url ? <img src={view.url} alt={t("La page avec ce bloc")} draggable={false} data-testid="text-box-page" className={cx("max-h-full max-w-full touch-none select-none bg-white object-contain shadow", b.placed && "cursor-move", !ok && "opacity-60")}
              onPointerDown={(e) => {
                if (!b.placed || !view.page.width) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { px: e.clientX, py: e.clientY, x: b.x, y: b.y, k: view.page.width / PT_PER_CM / e.currentTarget.getBoundingClientRect().width };
              }}
              onPointerMove={(e) => { const d = drag.current; if (d) set({ x: round(d.x + (e.clientX - d.px) * d.k), y: round(d.y + (e.clientY - d.py) * d.k) }); }}
              onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
              : !error && <span className="text-[12px] text-dim">Préparation du rendu…</span>}
          </div>
          {error ? <p className="text-[12px] text-bad" data-no-i18n>{error}</p>
            : <p className="text-[11px] text-dim">{view && !view.page.changed.length ? t("Aucune page ne change : ce fichier ne fait peut-être pas partie du document affiché.") : b.placed ? t("Tirez sur la page pour déplacer le bloc. Les distances partent du coin en haut à gauche du texte.") : t("Le bloc se met à la suite du texte, à l'endroit du curseur.")}</p>}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex-1 text-[11px] text-dim">Dans le code, chaque réglage a sa ligne et son nom : vous pourrez tout changer à la main.</span>
        <Btn onClick={closeModal}>Annuler</Btn>
        <Btn kind="primary" disabled={!ok} data-testid="text-box-insert" onClick={() => { closeModal(); insertTextBox(root, code); }}>Insérer le bloc</Btn>
      </div>
    </Dialog>
  );
}
