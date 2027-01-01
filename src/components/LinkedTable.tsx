// "Table linked to Excel" window: the file, the part of the sheet, the columns, the look; the preview is drawn by Typst, nothing is written before "Insert".
import { useEffect, useMemo, useState } from "react";
import { insertLinked, pickTable } from "../actions";
import { api, errMsg, type DataTable } from "../api";
import { currentLang, t } from "../i18n";
import { linkedTable, tableCsv } from "../lib/linked-table";
import { chosenName } from "../lib/tree";
import { DATA, useChart } from "./ChartPicker";
import { closeModal, Dialog } from "./Dialog";
import { SheetGrid } from "./SheetGrid";
import { Btn, cx } from "./ui";

const COLORS: [string | null, string][] = [[null, "Aucune"], ["#d9d9d9", "Gris"], ["#cfe2f3", "Bleu"], ["#d9ead3", "Vert"], ["#fce5cd", "Orange"], ["#ead1dc", "Rose"]];

export function LinkedTable({ root }: { root: string }) {
  const [file, setFile] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [table, setTable] = useState<DataTable | null>(null);
  const [off, setOff] = useState<string[]>([]); // columns left out
  const [caption, setCaption] = useState("");
  const [color, setColor] = useState<string | null>("#d9d9d9");
  const [stripes, setStripes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!file) return;
    let live = true;
    api.tableRead(file, sheet, currentLang(), zone).then((x) => { if (live) { setTable(x); setError(null); } }).catch((e) => { if (live) { setTable(null); setError(errMsg(e)); } });
    return () => { live = false; };
  }, [file, sheet, zone]);
  const cols = useMemo(() => table?.columns.flatMap((c, i) => (off.includes(c) ? [] : [i])) ?? [], [table, off]);
  const csv = useMemo(() => (table && cols.length ? tableCsv(table, cols) : ""), [table, cols]);
  const o = { cols, caption, color, stripes };
  const shot = useChart(root, table && cols.length ? linkedTable(table, o, DATA, "tab:apercu") : null, csv, 200);
  const choose = async () => { const f = await pickTable(); if (f) { setFile(f); setSheet(null); setZone(null); setOff([]); setTable(null); setError(null); } };
  const go = async () => {
    if (!table || !file) return;
    setBusy(true);
    const ok = await insertLinked(root, table, csv, o, chosenName(file), { file, sheet: table.sheet || null, zone, text: true });
    setBusy(false);
    if (ok) closeModal();
  };
  return (
    <Dialog title="Tableau lié à Excel" wide={file ? "full" : true}>
      {!file ? (
        <div className="space-y-3 text-[13px]">
          <p>Choisissez un fichier Excel ou CSV : le tableau du document suivra ce fichier à chaque enregistrement.</p>
          <Btn kind="primary" onClick={() => void choose()} data-testid="linked-file">Choisir un fichier Excel ou CSV…</Btn>
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(300px,45%)_1fr] gap-4 text-[13px]" data-testid="linked-table">
          <div className="min-w-0 space-y-3">
            <div className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate" data-no-i18n title={file}>{chosenName(file)}</b><Btn onClick={() => void choose()}>Changer</Btn></div>
            <SheetGrid file={file} sheet={sheet} zone={zone} onPick={(s, z) => { if (s !== (table?.sheet ?? sheet)) setOff([]); setSheet(s); setZone(z); }} />
            {table && (
              <fieldset>
                <legend className="mb-1">Colonnes à montrer</legend>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto">
                  {table.columns.map((c, i) => (
                    <label key={c} className={cx("flex items-center gap-1.5 rounded border px-2 py-1", cols.includes(i) ? "border-acc bg-acc/10" : "border-line")}>
                      <input type="checkbox" checked={cols.includes(i)} onChange={() => setOff((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]))} /><span data-no-i18n>{c}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {table?.cut && <p className="text-warn">Tableau très grand : seules les 5 000 premières lignes et 100 premières colonnes sont lues.</p>}
          </div>
          <div className="min-w-0 space-y-3">
            <div className="h-[40vh] overflow-auto rounded border border-line bg-white p-2">
              {shot && "url" in shot ? <img src={shot.url} alt={t("Aperçu du tableau")} className="mx-auto max-w-full" /> : <span className={shot ? "text-red-600" : "text-neutral-400"}>{shot ? shot.error : "…"}</span>}
            </div>
            <label className="block"><span className="text-[12px] text-dim">Titre du tableau (facultatif)</span><input value={caption} onChange={(e) => setCaption(e.target.value)} className="w-full px-2 py-1" data-testid="linked-caption" /></label>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1" role="radiogroup" aria-label={t("Couleur de la première ligne")}>
                <span className="mr-1">Couleur de la première ligne</span>
                {COLORS.map(([c, name]) => <button key={name} role="radio" aria-checked={color === c} title={t(name)} aria-label={t(name)} onClick={() => setColor(c)} className={cx("h-6 w-6 rounded border", color === c ? "border-acc ring-2 ring-acc/50" : "border-line")} style={{ background: c ?? "#fff" }} />)}
                <input type="color" value={color ?? "#ffffff"} aria-label={t("Autre couleur")} title={t("Autre couleur")} onChange={(e) => setColor(e.target.value)} className="h-6 w-8" />
              </div>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={stripes} onChange={(e) => setStripes(e.target.checked)} /><span>Une ligne sur deux en gris</span></label>
            </div>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-bad">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Btn onClick={closeModal}>Annuler</Btn>
        {file && <Btn kind="primary" disabled={busy || !table || !cols.length || !shot || "error" in shot} onClick={() => void go()} data-testid="linked-insert">Insérer le tableau</Btn>}
      </div>
    </Dialog>
  );
}
