// Mail merge, at the top of the "Format" panel (never above the code: refused by the user): columns to place in the text,
// row-by-row preview, then "Create the PDFs".
import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, errMsg, type MergeReport } from "../api";
import { changeSheet, insertField, refreshMerge, requestOf, setPattern, showRow, startMerge, stopMerge, useMerge } from "../actions";
import { currentLang, t } from "../i18n";
import { open as openDialog } from "../lib/dialog";
import { emptyCells, field, rowName } from "../lib/merge-fields";
import { chosenName } from "../lib/tree";
import { useStore } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

export function MergePanel({ root }: { root: string }) {
  const m = useMerge((s) => s[root]);
  const buffers = useStore((s) => s.projects[root]?.buffers);
  const on = !!m;
  // The document or the table (saved in Excel) changed: the columns used and the values follow.
  useEffect(() => {
    if (!on) return;
    const id = setTimeout(() => void refreshMerge(root), 700);
    return () => clearTimeout(id);
  }, [root, on, buffers]);
  useEffect(() => {
    if (!on) return;
    const f = () => void refreshMerge(root);
    window.addEventListener("focus", f);
    return () => window.removeEventListener("focus", f);
  }, [root, on]);
  if (!m) return null;
  const n = m.table?.rows.length ?? 0, row = m.row;
  return (
    <section className="space-y-2 rounded border border-acc/50 bg-acc/5 p-2 text-[12px]" aria-label="Publipostage" data-testid="merge-panel">
      <div className="flex items-center gap-2">
        <b className="flex-1">Publipostage</b>
        <button className="rounded px-1.5 text-dim hover:bg-raise hover:text-fg" title="Fermer le publipostage (le texte garde ses champs)" aria-label="Fermer le publipostage" onClick={() => stopMerge(root)}>×</button>
      </div>
      <div className="flex items-center gap-2">
        <button className="min-w-0 flex-1 truncate text-left text-acc hover:underline" title={`${m.file}\n${t("Cliquer pour choisir un autre tableau")}`} onClick={() => void startMerge(root, true)} data-no-i18n>{chosenName(m.file)}</button>
        <span className="shrink-0 text-dim">{n === 1 ? t("1 ligne") : t("{n} lignes", { n })}</span>
      </div>
      {m.table && m.table.sheets.length > 1 && (
        <select value={m.sheet ?? m.table.sheet} onChange={(e) => void changeSheet(root, e.target.value)} aria-label={t("Feuille")} className="w-full px-1 py-1" data-no-i18n>{m.table.sheets.map((s) => <option key={s}>{s}</option>)}</select>
      )}
      {m.error && <p role="alert" className="text-bad">{m.error}</p>}
      <div>
        <div className="mb-1 text-dim">1. Cliquez sur une colonne pour la poser dans le texte, là où est le curseur :</div>
        <div className="flex max-h-32 flex-wrap gap-1 overflow-auto">
          {m.table?.columns.map((c) => (
            <button key={c} onMouseDown={(e) => e.preventDefault()} onClick={() => insertField(root, c)} title={t("Pose {field} là où est le curseur", { field: field(c) })}
              className={cx("max-w-full truncate rounded border px-1.5 py-0.5 hover:border-acc", m.used.includes(c) ? "border-acc/60 bg-acc/10 text-acc" : "border-line bg-raise")} data-no-i18n>{m.used.includes(c) ? "✓ " : ""}{c}</button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1 text-dim">2. Regardez le résultat dans l'aperçu :</div>
        <div className="flex items-center gap-1">
          <button aria-label={t("Ligne précédente")} title={t("Ligne précédente")} disabled={row === null || row <= 0} onClick={() => showRow(root, row! - 1)} className="rounded bg-raise px-2 py-1 hover:bg-line disabled:opacity-40">◀</button>
          <span className={cx("min-w-0 flex-1 truncate text-center", row === null && "text-dim")} data-testid="merge-row" data-no-i18n>{row === null || !m.table ? "—" : `${row + 1}. ${rowName(m.table, row)}`}</span>
          <button aria-label={t("Ligne suivante")} title={t("Ligne suivante")} disabled={row === null || row >= n - 1} onClick={() => showRow(root, row! + 1)} className="rounded bg-raise px-2 py-1 hover:bg-line disabled:opacity-40">▶</button>
        </div>
        <label className="mt-1 flex items-center gap-1.5"><input type="checkbox" checked={row !== null} onChange={() => showRow(root, row === null ? 0 : null)} data-testid="merge-show" /><span>Remplir l'aperçu avec cette ligne</span></label>
      </div>
      <Btn kind="primary" className="w-full" disabled={!m.table || !m.used.length} title={m.used.length ? undefined : t("Posez d'abord au moins une colonne dans le texte")} onClick={() => useStore.setState({ modal: { type: "merge-run", root } })} data-testid="merge-create">3. Créer les PDF…</Btn>
    </section>
  );
}

export function MergeRun({ root }: { root: string }) {
  const m = useMerge((s) => s[root]);
  const [all, setAll] = useState(true);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [step, setStep] = useState<[number, number] | null>(null);
  const [done, setDone] = useState<MergeReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pattern = m?.pattern;
  useEffect(() => { const id = setTimeout(() => void refreshMerge(root), 300); return () => clearTimeout(id); }, [root, pattern]);
  const table = m?.table;
  const rows = useMemo(() => (table ? table.rows.map((_, i) => i).filter((i) => all || picked.has(i)) : []), [table, all, picked]);
  if (!m || !table) return null;
  const holes = emptyCells(table, m.used, rows);
  const names = (list: number[]) => list.slice(0, 4).map((r) => rowName(table, r)).join(", ") + (list.length > 4 ? "…" : "");

  const run = async () => {
    const parent = await openDialog({ directory: true, title: t("Où créer le dossier des PDF ?") });
    const request = requestOf(root);
    if (!parent || !request) return;
    setError(null); setStep([0, rows.length]);
    const off = await listen<[number, number]>("merge-step", (e) => setStep(e.payload)).catch(() => () => {});
    try { setDone(await api.mergeRun({ request, file: m.file, sheet: m.sheet, rows, parent, folder: t("PDF {name}", { name: chosenName(m.file).replace(/\.[^.]*$/, "") }), pattern: m.pattern, lang: currentLang() })); }
    catch (e) { setError(errMsg(e)); }
    finally { off(); setStep(null); }
  };

  if (done) {
    return (
      <Dialog title="Publipostage" wide>
        <div className="space-y-2 text-[13px]" data-testid="merge-done">
          <p className="font-medium">{done.done === 1 ? t("✓ 1 PDF créé.") : t("✓ {n} PDF créés.", { n: done.done })}{done.stopped ? " " + t("Arrêté à votre demande.") : ""}</p>
          {done.failed.length > 0 && <div className="rounded border border-bad/50 p-2"><b className="text-bad">{t("Sans PDF ({n}) :", { n: done.failed.length })}</b><ul className="max-h-40 overflow-auto">{done.failed.map(([n, e]) => <li key={n}><b data-no-i18n>{n}</b> : <span data-no-i18n>{e}</span></li>)}</ul></div>}
          <p className="break-all text-dim" data-no-i18n>{done.folder}</p>
        </div>
        <div className="mt-4 flex justify-end gap-2"><Btn onClick={closeModal}>Fermer</Btn>{done.folder && <Btn kind="primary" onClick={() => void revealItemInDir(done.folder)}>Ouvrir le dossier</Btn>}</div>
      </Dialog>
    );
  }
  if (step) {
    return (
      <Dialog title="Publipostage" onClose={() => {}}>
        <p className="mb-2 text-[13px]" role="status">{t("PDF {i} sur {n}…", { i: Math.min(step[0] + 1, step[1]), n: step[1] })}</p>
        <progress className="w-full" value={step[0]} max={step[1]} />
        <div className="mt-4 flex justify-end"><Btn onClick={() => void api.mergeStop()} data-testid="merge-stop">Arrêter</Btn></div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Créer les PDF" wide>
      <div className="space-y-3 text-[13px]" data-testid="merge-run">
        <div className="space-y-1">
          <label className="flex items-center gap-2"><input type="radio" checked={all} onChange={() => setAll(true)} /><span>{t("Toutes les lignes ({n})", { n: table.rows.length })}</span></label>
          <label className="flex items-center gap-2"><input type="radio" checked={!all} onChange={() => { setAll(false); if (!picked.size && m.row !== null) setPicked(new Set([m.row])); }} data-testid="merge-some" /><span>Seulement certaines</span></label>
          {!all && (
            <div className="ml-6 max-h-40 overflow-auto rounded border border-line p-1">
              {table.rows.map((_, i) => (
                <label key={i} className="flex items-center gap-2 px-1 py-0.5 hover:bg-raise"><input type="checkbox" checked={picked.has(i)} onChange={() => { const p = new Set(picked); if (!p.delete(i)) p.add(i); setPicked(p); }} /><span data-no-i18n>{rowName(table, i)}</span></label>
              ))}
            </div>
          )}
        </div>
        <label className="block"><span>Nom de chaque PDF</span>
          <input value={m.pattern} onChange={(e) => setPattern(root, e.target.value)} className="w-full px-2 py-1.5" data-writing data-testid="merge-pattern" /></label>
        <div className="flex flex-wrap items-center gap-1 text-[12px]"><span className="text-dim">Ajouter au nom :</span>
          {table.columns.slice(0, 20).map((c) => <button key={c} className="rounded border border-line bg-raise px-1.5 py-0.5 hover:border-acc" onClick={() => setPattern(root, `${m.pattern} ${field(c)}`.trim())} data-no-i18n>{c}</button>)}
        </div>
        {rows.length > 0 && <p className="truncate text-[12px] text-dim">{t("Par exemple : {name}", { name: `${m.names[rows[0]!] ?? ""}.pdf` })}</p>}
        {holes.length > 0 && (
          <div className="rounded border border-warn/50 bg-warn/10 p-2" data-testid="merge-holes">
            <b>Cases vides dans le tableau : la place restera vide.</b>
            <ul>{holes.map((h) => <li key={h.column}>{t("{column} : {n} ({who})", { column: h.column, n: h.rows.length, who: names(h.rows) })}</li>)}</ul>
          </div>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
      </div>
      <div className="mt-4 flex items-center justify-end gap-2">
        <span className="mr-auto text-[11px] text-dim">Un dossier neuf est créé. Rien n'est remplacé ni envoyé sur internet.</span>
        <Btn onClick={closeModal}>Annuler</Btn>
        <Btn kind="primary" disabled={!rows.length} onClick={() => void run()} data-testid="merge-go">{rows.length === 1 ? t("Créer 1 PDF…") : t("Créer {n} PDF…", { n: rows.length })}</Btn>
      </div>
    </Dialog>
  );
}
