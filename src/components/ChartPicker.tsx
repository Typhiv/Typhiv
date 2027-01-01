// "Chart" window: 1. the table (Excel, CSV or pasted), 2. the columns, 3. the kind of chart, with a large preview.
// Everything is set in advance from the data; each picture is drawn by Typst and nothing is written before "Insert".
import { useEffect, useMemo, useState } from "react";
import { addBeside, chartPath, chartsHere, chartSource, markSource, openChart, openChartsFile, refreshChart, saveChart, type OpenChart } from "../actions/data";
import { chartAt, draftCode, draftCols, findCharts, withCode, withPath, withSettings, type Draft } from "../lib/chart-edit";
import { api, errMsg, type DataTable } from "../api";
import { CHART_PREVIEW, insertChart, pickTable, sameData, updateChartData } from "../actions";
import { currentLang, t } from "../i18n";
import { CHART_SWATCHES, CHART_TYPES, CHART_HEIGHT, canError, canTrend, colsOf, docLang, chartCall, chartCsv, guessChart, isNumeric, marginCode, numericNames, type ChartOptions, type ErrorKind } from "../lib/charts";
import { SCHEMA_COLORS, SCHEMA_SWATCHES } from "../lib/schemas";
import { basename, chosenName } from "../lib/tree";
import { getProject } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { ChartIdeas } from "./ChartIdeas";
import { SheetGrid } from "./SheetGrid";
import { Btn, cx, Working } from "./ui";

export const DATA = CHART_PREVIEW;
type Shot = { url: string } | { error: string };

export function useChart(root: string, code: string | null, csv: string, delay: number): Shot | null {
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

const ERRORS: { id: ErrorKind; label: string }[] = [
  { id: "none", label: "Aucune" },
  { id: "columns", label: "Écart-type écrit dans le tableau" },
  { id: "measures", label: "Moyenne et écart-type calculés" },
  { id: "fixed", label: "Même marge partout" },
];

function Kind({ root, o, cols, id, csv, on, pick }: { root: string; o: ChartOptions; cols: number[]; id: ChartOptions["type"]; csv: string; on: boolean; pick: () => void }) {
  const def = CHART_TYPES.find((x) => x.id === id)!;
  const s = useChart(root, "#" + chartCall({ ...o, type: id, values: false, titleX: "", titleY: "", height: CHART_HEIGHT }, DATA, colsOf(cols)), csv, 300);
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
  const [zone, setZone] = useState<string | null>(null); // part of the sheet
  const [table, setTable] = useState<DataTable | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [edit, setEdit] = useState<OpenChart | null>(null);
  /** New chart to place next to this one; `shared`: with the same data file. */
  const [beside, setBeside] = useState<OpenChart | null>(null);
  const [shared, setShared] = useState(false);
  const [here] = useState(() => chartsHere(root));
  const [codeOpen, setCodeOpen] = useState(false);
  const [follow, setFollow] = useState<boolean | null>(null);
  const o = draft?.o ?? null;
  const [error, setError] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const [old, setOld] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<string | null>(null);

  const use = (tb: DataTable) => { setTable(tb); setDraft({ o: guessChart(tb), raw: null, cols: null }); setError(null); };
  /** Chart already placed: its settings, read in the document. */
  const reopen = async (chart: OpenChart["chart"]) => {
    try {
      const c = await openChart(root, chart);
      setEdit(c); setCodeOpen(true); setTable(c.table); setError(null);
      setDraft({ o: c.before, raw: c.text.slice(chart.from, chart.to), cols: c.table.columns.map((_, i) => i) });
    } catch (e) { setError(errMsg(e)); }
  };
  // Cursor in a chart: that is the one to change.
  useEffect(() => {
    const c = chartAt(here.charts, here.pos);
    if (c) void reopen(c);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const startBeside = () => { if (!edit) return; setBeside(edit); setEdit(null); setTable(null); setDraft(null); setFile(null); setShared(false); };
  const sameTable = () => {
    if (!beside) return;
    const tb = beside.table, all = tb.columns.map((_, i) => i), o = guessChart(tb);
    setShared(true); setTable(tb); setError(null);
    setDraft({ o, raw: chartCall(o, beside.chart.path, colsOf(all)), cols: all });
  };
  const read = async (f: string, sheet: string | null, part: string | null = null) => {
    try {
      const tb = await api.tableRead(f, sheet, currentLang(), part);
      // Same columns: only the rows changed, the settings already made are kept.
      if (table && file === f && o && tb.columns.join("\n") === table.columns.join("\n")) { setTable(tb); setError(null); } else use(tb);
      setFile(f); setZone(part);
    } catch (e) { setError(errMsg(e)); }
  };
  const choose = async () => { const f = await pickTable(); if (!f) return; setReading(f); await read(f, null); setReading(null); };
  const paste = async () => { try { use(await api.tablePaste(pasted)); setFile(null); } catch (e) { setError(errMsg(e)); } };
  const set = (x: Partial<ChartOptions>) => setDraft((d) => (d ? withSettings(d, x) : d));

  const cols = useMemo(() => (draft ? draftCols(draft) : []), [draft]);
  // Chart already placed: its data file as it is; otherwise the chosen columns.
  const csv = useMemo(() => (edit ? edit.csv : shared && beside ? beside.csv : table && cols.length ? chartCsv(table, { x: cols[0]!, ys: cols.slice(1) }) : ""), [table, cols, edit, shared, beside]);
  const name = file ? chosenName(file) : t("donnees");
  const sheet = table && table.sheets.length > 1 ? table.sheet : "";
  const dataName = sheet ? `${name.replace(/\.[^.]*$/, "")} ${sheet}` : name;
  const shownPath = edit ? edit.chart.path : shared && beside ? beside.chart.path : chartPath(dataName);
  const code = draft ? draftCode(draft, shownPath) : "";
  const readable = !!draft && findCharts(code).length > 0;
  const ready = !!o && o.ys.length > 0 && readable;
  const big = useChart(root, draft && (ready || draft.raw !== null) ? "#" + withPath(code, shownPath, DATA) : null, csv, 200);
  useEffect(() => {
    let live = true;
    void (csv && !edit && !beside ? sameData(root, dataName, csv) : Promise.resolve(null)).then((p) => { if (live) setOld(p); });
    return () => { live = false; };
  }, [root, dataName, csv, edit, beside]);

  const from = file ? { file, sheet: table?.sheet || null, zone } : null;
  const save = async () => { if (!edit || !o) return; setBusy(true); const ok = await saveChart(root, edit, o, code, table ?? undefined); setBusy(false); if (ok) closeModal(); };
  /** New numbers from Excel, the settings in progress being kept. */
  const refresh = async (again: boolean, part?: { sheet: string; zone: string | null }) => {
    if (!edit) return;
    const f = again ? null : chartSource(root, edit.path);
    const src = (f && part ? { ...f, ...part } : f) ?? await pickTable().then((x) => (x ? { file: x, sheet: null } : null));
    if (!src) return;
    setBusy(true);
    if (await refreshChart(root, edit, src)) {
      try { const c = await openChart(root, edit.chart); setEdit({ ...edit, csv: c.csv }); setTable(c.table); } catch (e) { setError(errMsg(e)); }
    }
    setBusy(false);
  };
  const go = async (update: boolean) => {
    if (!table || !o) return;
    setBusy(true);
    const ok = beside ? await addBeside(root, beside, table, o, code, shared ? null : { csv, name: dataName, from }) : update && old ? await updateChartData(root, old, csv, from) : await insertChart(root, table, csv, o, dataName, null, from, draft!.raw);
    setBusy(false);
    if (ok) closeModal();
  };

  if (!table || !o) {
    return (
      <Dialog title={beside ? "Ajouter un graphique à côté" : "Graphique"} wide>
        <div className="space-y-3 text-[13px]" data-testid="chart-source">
          <p>Choisissez un tableau : la première ligne donne le nom des colonnes, puis une ligne par élément.</p>
          {beside && <div><Btn onClick={sameTable} data-testid="chart-same">Reprendre les mêmes données</Btn></div>}
          <Btn kind="primary" disabled={!!reading} onClick={() => void choose()} data-testid="chart-file">Choisir un fichier Excel ou CSV…</Btn>
          {reading && <Working text={t("Lecture de « {file} »…", { file: chosenName(reading) })} />}
          <label className="block">
            <span className="mb-1 block text-dim">Ou collez ici un tableau copié dans Excel :</span>
            <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={7} spellCheck={false} data-writing data-testid="chart-paste" className="w-full px-2 py-1 font-mono text-[12px]"
              placeholder={t("Ville") + "\t2024\t2025\nParis\t12\t14\nLyon\t8\t9"} />
          </label>
          {!beside && here.charts.length > 0 && (
            <div data-testid="chart-placed">
              <p className="mb-1 text-dim">Ou modifiez un graphique de ce fichier :</p>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
                {here.charts.map((c) => <Btn key={c.from} onClick={() => void reopen(c)}>{t("{name}, ligne {n}", { name: basename(c.path), n: c.line })}</Btn>)}
              </div>
            </div>
          )}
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
    <Dialog title={edit ? "Modifier le graphique" : "Graphique"} wide="full">
      <div className="grid grid-cols-[minmax(260px,36%)_1fr] gap-4 text-[13px]" data-testid="chart-picker">
        <div className="min-w-0 space-y-3">
          <div className="flex items-center gap-2">
            <b className="min-w-0 flex-1 truncate" data-no-i18n title={edit?.path ?? file ?? undefined}>{edit ? edit.path : shared && beside ? beside.path : file ? name : t("Tableau collé")}</b>
            {edit ? (() => {
              const src = chartSource(root, edit.path);
              return <>
                {src && <Btn disabled={busy} data-testid="chart-refresh" title={t("Relit {file} et met les nouveaux chiffres", { file: src.file })} onClick={() => void refresh(false)}>↻ Relire Excel</Btn>}
                <Btn disabled={busy} data-testid="chart-refresh-other" title="Choisir un fichier Excel ou CSV avec les mêmes colonnes : seuls les chiffres changent" onClick={() => void refresh(true)}>Nouveaux chiffres…</Btn>
              </>;
            })() : <Btn onClick={() => { setTable(null); setDraft(null); setShared(false); setZone(null); setFile(null); }}>Changer</Btn>}
          </div>
          {edit && chartSource(root, edit.path) && (
            <label className="flex items-center gap-1.5" title={chartSource(root, edit.path)!.file}>
              <input type="checkbox" checked={follow ?? chartSource(root, edit.path)!.follow !== false} data-testid="chart-follow"
                onChange={(e) => { setFollow(e.target.checked); markSource(root, edit.path, { follow: e.target.checked }); }} />
              <span>{t("Suivre « {file} » : nouveaux chiffres dès qu'il est enregistré", { file: chosenName(chartSource(root, edit.path)!.file) })}</span>
            </label>
          )}
          {/* The part of the sheet: with the mouse or by its rows and columns. Chart already placed: folded, the same columns are needed. */}
          {!edit && file && !shared && <SheetGrid file={file} sheet={table.sheet || null} zone={zone} onPick={(s, z) => void read(file, s || null, z)} />}
          {edit && chartSource(root, edit.path) && (
            <details data-testid="chart-zone">
              <summary className="cursor-pointer">Lignes et colonnes prises dans le fichier</summary>
              <div className="mt-1"><SheetGrid file={chartSource(root, edit.path)!.file} sheet={chartSource(root, edit.path)!.sheet} zone={chartSource(root, edit.path)!.zone ?? null} onPick={(s, z) => void refresh(false, { sheet: s, zone: z })} /></div>
            </details>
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
          {(!file || edit || shared) && <div className="max-h-44 overflow-auto rounded border border-line">
            <table className="w-full text-[11px]" data-no-i18n>
              <thead className="sticky top-0 bg-raise"><tr>{table.columns.map((c, i) => <th key={c} className={cx("whitespace-nowrap px-2 py-1 text-left", (i === o.x || o.ys.includes(i)) && "text-acc")}>{c}</th>)}</tr></thead>
              <tbody>{table.rows.slice(0, 30).map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, k) => <td key={k} className="max-w-40 truncate px-2 py-0.5">{c.text}</td>)}</tr>)}</tbody>
            </table>
          </div>}
          {table.cut && <p className="text-warn">Tableau très grand : seules les 5 000 premières lignes et 100 premières colonnes sont lues.</p>}
          <details open={codeOpen} onToggle={(e) => setCodeOpen(e.currentTarget.open)} data-testid="chart-code-box">
            <summary className="cursor-pointer">Code du graphique</summary>
            <textarea value={"#" + code} onChange={(e) => setDraft((d) => (d ? withCode({ ...d, raw: code }, e.target.value, table) : d))} rows={7} spellCheck={false} data-no-i18n data-testid="chart-code"
              className="mt-1 w-full px-2 py-1 font-mono text-[12px]" />
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-dim">
              <span className="min-w-0 flex-1">{readable ? "Modifiez-le librement : l'aperçu et les réglages suivent." : "Code incomplet : il doit contenir graphique(csv(\"…\"), …)."}</span>
              {edit && <Btn onClick={() => { closeModal(); void openChartsFile(root); }} title="Le fichier du projet qui dessine tous les graphiques : couleurs, traits, tailles…">Ouvrir graphiques.typ</Btn>}
            </div>
          </details>
        </div>
        <div className="min-w-0 space-y-3">
          <ChartIdeas root={root} table={table} onPick={(x) => set(edit ? { ...x, caption: o.caption } : x)} />
          <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label={t("Genre de graphique")}>
            {CHART_TYPES.map((x) => <Kind key={x.id} root={root} o={o} cols={cols} id={x.id} csv={csv} on={o.type === x.id} pick={() => set({ type: x.id })} />)}
          </div>
          <div className="grid h-[34vh] min-h-48 place-items-center overflow-hidden rounded border border-line bg-white p-2" data-testid="chart-big">
            {big && "url" in big ? <img src={big.url} alt={t("Aperçu du graphique")} className="max-h-full max-w-full object-contain" />
              : big ? <span className="p-2 text-red-600">{big.error}</span> : <span className="text-neutral-400">…</span>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {!edit && !beside && <label className="col-span-2"><span className="text-[12px] text-dim">Légende (sous le graphique)</span>
              <input value={o.caption} onChange={(e) => set({ caption: e.target.value })} className="w-full px-2 py-1" data-testid="chart-caption" /></label>}
            <label className="col-span-2"><span className="text-[12px] text-dim">Titre au-dessus du dessin (facultatif)</span>
              <input value={o.title} onChange={(e) => set({ title: e.target.value })} className="w-full px-2 py-1" data-testid="chart-title" /></label>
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
            {canTrend(o.type) && (
              <label className={cx("flex items-center gap-1.5", !numericNames(table, o.x) && "opacity-50")} title={numericNames(table, o.x) ? "Droite la plus proche des points, avec son équation" : "Il faut des nombres dans la colonne des noms (un temps, une température…)"}>
                <input type="checkbox" checked={o.trend} disabled={!numericNames(table, o.x)} onChange={(e) => set({ trend: e.target.checked })} data-testid="chart-trend" /><span>Droite de tendance</span>
              </label>
            )}
            <label className="flex items-center gap-1.5"><span>Hauteur</span>
              <input type="range" min={6} max={30} value={o.height} onChange={(e) => set({ height: Number(e.target.value) })} data-testid="chart-height" /></label>
          </div>
          {canError(o.type) && (
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2"><span>Barres d'erreur</span>
                <select value={o.errors} onChange={(e) => set({ errors: e.target.value as ErrorKind })} className="px-2 py-1" data-testid="chart-errors">
                  {ERRORS.map((x) => <option key={x.id} value={x.id}>{t(x.label)}</option>)}
                </select>
              </label>
              {o.errors === "columns" && o.ys.map((y) => (
                <label key={y} className="flex items-center gap-1.5"><span data-no-i18n>{table.columns[y]} ±</span>
                  <select value={o.errCols[y] ?? ""} className="px-2 py-1" data-no-i18n data-testid={`chart-err-${y}`}
                    onChange={(e) => { const { [y]: _, ...rest } = o.errCols; set({ errCols: e.target.value === "" ? rest : { ...rest, [y]: Number(e.target.value) } }); }}>
                    <option value="">—</option>
                    {table.columns.map((c, i) => i !== o.x && i !== y && isNumeric(table, i) && <option key={c} value={i}>{c}</option>)}
                  </select>
                </label>
              ))}
              {o.errors === "fixed" && (
                <input value={o.margin} onChange={(e) => set({ margin: e.target.value })} placeholder={t("0,5 ou 5 %")} aria-label={t("Marge")} data-testid="chart-margin"
                  className={cx("w-28 px-2 py-1", o.margin.trim() && !marginCode(o.margin) && "border-bad")} />
              )}
              {o.errors === "measures" && <span className="text-[12px] text-dim">{o.ys.length > 1 ? "Les colonnes cochées sont les mesures répétées : le graphique montre leur moyenne." : "Cochez au moins deux colonnes de mesures."}</span>}
            </div>
          )}
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-[11px] text-dim">{edit ? "Seuls les réglages changés sont réécrits dans votre document." : "Les données choisies sont copiées dans le dossier « donnees » du projet. Le fichier d'origine n'est pas modifié."}</span>
        {edit && <Btn disabled={busy} onClick={startBeside} data-testid="chart-beside" title="Un deuxième ou un troisième graphique dans la même figure, avec ses propres données et son style">＋ Graphique à côté</Btn>}
        <Btn onClick={closeModal}>Annuler</Btn>
        {!edit && !beside && old && <Btn disabled={!ready || busy} onClick={() => void go(true)} data-testid="chart-update" title={t("Remplace {path} : les graphiques déjà posés prennent les nouveaux chiffres", { path: old })}>Mettre à jour les graphiques existants</Btn>}
        {edit ? <Btn kind="primary" disabled={busy || !ready} onClick={() => void save()} data-testid="chart-save">Appliquer</Btn>
          : <Btn kind="primary" disabled={busy || !ready || !big || !("url" in big)} onClick={() => void go(false)} data-testid="chart-insert">{beside ? "Ajouter à côté" : "Insérer le graphique"}</Btn>}
      </div>
    </Dialog>
  );
}
