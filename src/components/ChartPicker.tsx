// "Chart" window: 1. the table (Excel, CSV or pasted), 2. the columns, 3. the kind of chart, with a large preview.
// Everything is set in advance from the data; each picture is drawn by Typst and nothing is written before "Insert".
import { useEffect, useMemo, useState } from "react";
import { api, errMsg, type DataTable } from "../api";
import { insertChart, pickTable, sameData, updateChartData } from "../actions";
import { currentLang, t } from "../i18n";
import { CHART_SWATCHES, CHART_TYPES, docLang, chartCall, chartCsv, guessChart, isNumeric, type ChartOptions } from "../lib/charts";
import { SCHEMA_COLORS, SCHEMA_SWATCHES } from "../lib/schemas";
import { basename } from "../lib/tree";
import { getProject } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

const DATA = "/.typhive/graphique-apercu.csv";
type Shot = { url: string } | { error: string };

function useChart(root: string, code: string | null, csv: string, delay: number): Shot | null {
  const [s, setS] = useState<Shot | null>(null);
  useEffect(() => {
    if (!code) return setS(null);
    let live = true, url = "";
    const lang = docLang(Object.values(getProject(root)?.buffers ?? {}));
    const id = setTimeout(() => void api.chartPreview(root, `#set text(lang: "${lang}")\n${code}`, csv)
      .then((r) => { if (live) { url = URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" })); setS({ url }); } })
      .catch((e) => { if (live) setS({ error: errMsg(e) }); }), delay);
    return () => { live = false; clearTimeout(id); if (url) setTimeout(() => URL.revokeObjectURL(url), 2000); };
  }, [root, code, csv, delay]);
  return s;
}

function Kind({ root, o, id, csv, on, pick }: { root: string; o: ChartOptions; id: ChartOptions["type"]; csv: string; on: boolean; pick: () => void }) {
  const def = CHART_TYPES.find((x) => x.id === id)!;
  const s = useChart(root, "#" + chartCall({ ...o, type: id, values: false, titleX: "", titleY: "" }, DATA), csv, 300);
  return (
    <button role="radio" aria-checked={on} title={t(def.hint)} data-testid={`chart-${id}`} onClick={pick}
      className={cx("rounded border p-1 text-left hover:border-acc", on ? "border-acc ring-2 ring-acc/50" : "border-line")}>
      <span className="grid h-16 place-items-center overflow-hidden rounded bg-white p-1">
        {s && "url" in s ? <img src={s.url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-neutral-400">{s ? "—" : "…"}</span>}
      </span>
      <span className="mt-1 block truncate text-center text-[11px] font-medium">{def.label}</span>
    </button>
  );
}

export function ChartPicker({ root }: { root: string }) {
  const [file, setFile] = useState<string | null>(null);
  const [table, setTable] = useState<DataTable | null>(null);
  const [o, setO] = useState<ChartOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [old, setOld] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const use = (tb: DataTable) => { setTable(tb); setO(guessChart(tb)); setError(null); };
  const read = async (f: string, sheet: string | null) => {
    try { use(await api.tableRead(f, sheet, currentLang())); setFile(f); } catch (e) { setError(errMsg(e)); }
  };
  const choose = async () => { const f = await pickTable(); if (f) await read(f, null); };
  const paste = async () => { try { use(await api.tablePaste(pasted)); setFile(null); } catch (e) { setError(errMsg(e)); } };
  const set = (x: Partial<ChartOptions>) => setO((c) => (c ? { ...c, ...x } : c));

  const csv = useMemo(() => (table && o ? chartCsv(table, o) : ""), [table, o]);
  const ready = !!o && o.ys.length > 0;
  const big = useChart(root, ready ? "#" + chartCall(o, DATA) : null, csv, 200);
  const name = file ? basename(file) : t("donnees");
  const sheet = table && table.sheets.length > 1 ? table.sheet : "";
  const dataName = sheet ? `${name.replace(/\.[^.]*$/, "")} ${sheet}` : name;
  useEffect(() => {
    let live = true;
    void (csv ? sameData(root, dataName, csv) : Promise.resolve(null)).then((p) => { if (live) setOld(p); });
    return () => { live = false; };
  }, [root, dataName, csv]);

  const go = async (update: boolean) => {
    if (!table || !o) return;
    setBusy(true);
    const ok = update && old ? await updateChartData(root, old, csv) : await insertChart(root, table, csv, o, dataName, null);
    setBusy(false);
    if (ok) closeModal();
  };

  if (!table || !o) {
    return (
      <Dialog title="Graphique" wide>
        <div className="space-y-3 text-[13px]" data-testid="chart-source">
          <p>Choisissez un tableau : la première ligne donne le nom des colonnes, puis une ligne par élément.</p>
          <Btn kind="primary" onClick={() => void choose()} data-testid="chart-file">Choisir un fichier Excel ou CSV…</Btn>
          <label className="block">
            <span className="mb-1 block text-dim">Ou collez ici un tableau copié dans Excel :</span>
            <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={7} spellCheck={false} data-writing data-testid="chart-paste" className="w-full px-2 py-1 font-mono text-[12px]"
              placeholder={t("Ville") + "\t2024\t2025\nParis\t12\t14\nLyon\t8\t9"} />
          </label>
          {error && <p role="alert" className="text-bad">{error}</p>}
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Btn onClick={closeModal}>Annuler</Btn>
          <Btn kind="primary" disabled={!pasted.trim()} onClick={() => void paste()} data-testid="chart-use-paste">Utiliser ce tableau</Btn>
        </div>
      </Dialog>
    );
  }

  const pie = o.type === "secteurs";
  const toggle = (c: number) => set({ ys: o.ys.includes(c) ? o.ys.filter((y) => y !== c) : pie ? [c] : [...o.ys, c].sort((a, b) => a - b) });
  return (
    <Dialog title="Graphique" wide="full">
      <div className="grid grid-cols-[minmax(260px,36%)_1fr] gap-4 text-[13px]" data-testid="chart-picker">
        <div className="min-w-0 space-y-3">
          <div className="flex items-center gap-2">
            <b className="min-w-0 flex-1 truncate" data-no-i18n title={file ?? undefined}>{file ? name : t("Tableau collé")}</b>
            <Btn onClick={() => { setTable(null); setO(null); }}>Changer</Btn>
          </div>
          {table.sheets.length > 1 && (
            <label className="flex items-center gap-2"><span>Feuille</span>
              <select value={table.sheet} onChange={(e) => file && void read(file, e.target.value)} className="min-w-0 flex-1 px-2 py-1" data-no-i18n>
                {table.sheets.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2"><span>Noms</span>
            <select value={o.x} onChange={(e) => { const x = Number(e.target.value); set({ x, ys: o.ys.filter((y) => y !== x) }); }} className="min-w-0 flex-1 px-2 py-1" data-testid="chart-x" data-no-i18n>
              {table.columns.map((c, i) => <option key={c} value={i}>{c}</option>)}
            </select>
          </label>
          <fieldset>
            <legend className="mb-1">Valeurs à dessiner</legend>
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto">
              {table.columns.map((c, i) => i !== o.x && (
                <label key={c} className={cx("flex items-center gap-1.5 rounded border px-2 py-1", o.ys.includes(i) ? "border-acc bg-acc/10" : "border-line", !isNumeric(table, i) && "opacity-50")}
                  title={isNumeric(table, i) ? undefined : t("Cette colonne ne contient pas de nombres")}>
                  <input type={pie ? "radio" : "checkbox"} checked={pie ? o.ys[0] === i : o.ys.includes(i)} disabled={!isNumeric(table, i)} onChange={() => (pie ? set({ ys: [i] }) : toggle(i))} />
                  <span data-no-i18n>{c}</span>
                </label>
              ))}
            </div>
            {!ready && <p className="mt-1 text-warn">Cochez au moins une colonne de nombres.</p>}
          </fieldset>
          <div className="max-h-44 overflow-auto rounded border border-line">
            <table className="w-full text-[11px]" data-no-i18n>
              <thead className="sticky top-0 bg-raise"><tr>{table.columns.map((c, i) => <th key={c} className={cx("whitespace-nowrap px-2 py-1 text-left", (i === o.x || o.ys.includes(i)) && "text-acc")}>{c}</th>)}</tr></thead>
              <tbody>{table.rows.slice(0, 30).map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, k) => <td key={k} className="max-w-40 truncate px-2 py-0.5">{c.text}</td>)}</tr>)}</tbody>
            </table>
          </div>
          {table.cut && <p className="text-warn">Tableau très grand : seules les 5 000 premières lignes et 100 premières colonnes sont lues.</p>}
        </div>
        <div className="min-w-0 space-y-3">
          <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label={t("Genre de graphique")}>
            {CHART_TYPES.map((x) => <Kind key={x.id} root={root} o={o} id={x.id} csv={csv} on={o.type === x.id} pick={() => set({ type: x.id })} />)}
          </div>
          <div className="grid h-[34vh] min-h-48 place-items-center overflow-hidden rounded border border-line bg-white p-2" data-testid="chart-big">
            {big && "url" in big ? <img src={big.url} alt={t("Aperçu du graphique")} className="max-h-full max-w-full object-contain" />
              : big ? <span className="p-2 text-red-600">{big.error}</span> : <span className="text-neutral-400">…</span>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2"><span className="text-[12px] text-dim">Légende (sous le graphique)</span>
              <input value={o.caption} onChange={(e) => set({ caption: e.target.value })} className="w-full px-2 py-1" data-testid="chart-caption" /></label>
            {!pie && <label><span className="text-[12px] text-dim">Titre de l'axe des noms</span><input value={o.titleX} onChange={(e) => set({ titleX: e.target.value })} className="w-full px-2 py-1" /></label>}
            {!pie && <label><span className="text-[12px] text-dim">Titre de l'axe des valeurs</span><input value={o.titleY} onChange={(e) => set({ titleY: e.target.value })} className="w-full px-2 py-1" /></label>}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1" role="radiogroup" aria-label={t("Couleurs")}>
              {SCHEMA_COLORS.map((c) => (
                <button key={c} role="radio" aria-checked={o.colors === c} title={t(SCHEMA_SWATCHES[c]!.label)} onClick={() => set({ colors: c })}
                  className={cx("flex h-6 w-12 overflow-hidden rounded border-2", o.colors === c ? "border-acc" : "border-transparent")}>
                  {CHART_SWATCHES[c]!.map((x) => <span key={x} className="h-full flex-1" style={{ background: x }} />)}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={o.values} onChange={(e) => set({ values: e.target.checked })} /><span>Écrire les valeurs</span></label>
          </div>
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-[11px] text-dim">Les données choisies sont copiées dans le dossier « donnees » du projet. Le fichier d'origine n'est pas modifié.</span>
        <Btn onClick={closeModal}>Annuler</Btn>
        {old && <Btn disabled={!ready || busy} onClick={() => void go(true)} data-testid="chart-update" title={t("Remplace {path} : les graphiques déjà posés prennent les nouveaux chiffres", { path: old })}>Mettre à jour les graphiques existants</Btn>}
        <Btn kind="primary" disabled={busy || !ready || !big || !("url" in big)} onClick={() => void go(false)} data-testid="chart-insert">Insérer le graphique</Btn>
      </div>
    </Dialog>
  );
}
