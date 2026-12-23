// Fenêtres « Tableau » et « Formule » : remplir une grille (ou y coller depuis Excel) et cliquer sur des boutons,
// sans connaître le code Typst. Le résultat est dessiné en direct par Typst, avec son code, avant d'être inséré au curseur.
import { useMemo, useState } from "react";
import { editors } from "../lib/bridge";
import { localPiece, MATH_GROUPS, matrixTypst, wrapMath } from "../lib/math-builder";
import { BORDERS, CELL_COLORS, needsWhite, paintCells, parseTsv, tableTypst, type Borders } from "../lib/table-builder";
import { translateDiag } from "../lib/typst-errors";
import { useTypstShot } from "../lib/use-typst-shot";
import { currentLang, t } from "../i18n";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

const insert = (root: string, code: string) => {
  const h = editors[root];
  if (!h) return;
  h.insert(code);
  closeModal();
  setTimeout(() => h.focus(), 0);
};

/** Hauteur fixe : la fenêtre est centrée, un aperçu qui grandit la ferait bouger sous la souris. Le résultat, dessiné par Typst pendant la saisie. Une erreur laisse la dernière image, pâlie : on voit ce qu'on vient de casser. */
function LiveShot({ root, code, empty, className }: { root: string; code: string; empty: string; className: string }) {
  const s = useTypstShot(root, code, currentLang());
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold text-dim">Aperçu</div>
      <div className={cx("grid place-items-center overflow-auto rounded border border-line bg-white p-3", className)} data-testid="live-shot">
        {s.url ? <img src={s.url} alt={t("Aperçu")} className={cx("max-w-none", s.error && "opacity-40")} /> : <span className="text-[12px] text-neutral-500">{code.trim() ? (s.error ? "—" : "…") : empty}</span>}
      </div>
      <div className="mt-1 h-4 truncate text-[11px] text-warn" role="status" data-testid="live-error">{s.error && translateDiag(s.error, currentLang()).text}</div>
    </div>
  );
}

type Fills = (string | undefined)[][];

export function TableBuilder({ root, initial }: { root: string; initial?: string[][] }) {
  const [rows, setRows] = useState<string[][]>(initial?.length ? initial : [["", "", ""], ["", "", ""], ["", "", ""]]);
  const [fills, setFills] = useState<Fills>([]);
  const [at, setAt] = useState({ r: 0, c: 0 });
  const [what, setWhat] = useState<"cell" | "row" | "col">("cell");
  const [borders, setBorders] = useState<Borders>("all");
  const [zebra, setZebra] = useState(false);
  const [header, setHeader] = useState(true);
  const [caption, setCaption] = useState("");
  const [label, setLabel] = useState("");
  const [center, setCenter] = useState(false);
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const code = useMemo(() => tableTypst(rows, { header, caption, label: label ? (label.startsWith("tab:") ? label : "tab:" + label) : "", align: center ? "center" : "left", borders, zebra, fills }), [rows, header, caption, label, center, borders, zebra, fills]);
  const set = (i: number, j: number, v: string) => setRows((rs) => rs.map((r, a) => (a === i ? Array.from({ length: cols }, (_, b) => (b === j ? v : r[b] ?? "")) : r)));
  const addRow = () => setRows((rs) => [...rs, Array(cols).fill("")]);
  const addCol = () => setRows((rs) => rs.map((r) => [...Array.from({ length: cols }, (_, b) => r[b] ?? ""), ""]));
  // Les couleurs suivent leurs cases quand une ligne ou une colonne disparaît.
  const delRow = (i: number) => {
    if (rows.length < 2) return;
    setRows(rows.filter((_, a) => a !== i));
    setFills(rows.map((_, a) => fills[a] ?? []).filter((_, a) => a !== i));
    setAt({ r: 0, c: 0 });
  };
  const delCol = (j: number) => {
    if (cols < 2) return;
    setRows(rows.map((r) => Array.from({ length: cols }, (_, b) => r[b] ?? "").filter((_, b) => b !== j)));
    setFills(fills.map((r) => Array.from({ length: cols }, (_, b) => r[b]).filter((_, b) => b !== j)));
    setAt({ r: 0, c: 0 });
  };
  const paint = (color: string | null) => setFills((f) => paintCells(f, { rows: rows.length, cols }, at, what, color));
  // Coller plusieurs cases d'Excel dans une case : la grille s'agrandit et se remplit à partir de là.
  const paste = (e: React.ClipboardEvent, i: number, j: number) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) return;
    e.preventDefault();
    const got = parseTsv(text);
    setRows((rs) => {
      const height = Math.max(rs.length, i + got.length), width = Math.max(cols, j + Math.max(...got.map((r) => r.length)));
      return Array.from({ length: height }, (_, a) => Array.from({ length: width }, (_, b) => got[a - i]?.[b - j] ?? rs[a]?.[b] ?? ""));
    });
  };
  // Entrée : case du dessous, comme dans un tableur (une ligne est ajoutée à la fin) ; Maj+Entrée : à la ligne dans la case.
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>, i: number, j: number) => {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (i === rows.length - 1) addRow();
    const grid = e.currentTarget.closest("table");
    setTimeout(() => grid?.querySelector<HTMLTextAreaElement>(`[data-cell="${i + 1},${j}"]`)?.focus(), 0);
  };
  return (
    <Dialog title={t("Tableau")} wide="full">
      <p className="mb-2 text-[12px] text-dim">Remplissez les cases, ou collez directement un tableau copié depuis Excel, LibreOffice ou Google Sheets dans une case.</p>
      <div className="max-h-[34vh] overflow-auto rounded border border-line" data-testid="table-grid">
        <table className="border-collapse text-[14px]">
          <thead>
            <tr>
              <th />
              {Array.from({ length: cols }, (_, j) => (
                <th key={j} className="px-1 text-[12px] font-normal text-dim">
                  <button title="Supprimer cette colonne" aria-label={t("Supprimer la colonne {n}", { n: j + 1 })} className="px-2 py-0.5 hover:text-bad" onClick={() => delCol(j)}>✕</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="text-[12px] text-dim">
                  <button title="Supprimer cette ligne" aria-label={t("Supprimer la ligne {n}", { n: i + 1 })} className="px-2 py-1 hover:text-bad" onClick={() => delRow(i)}>✕</button>
                </td>
                {Array.from({ length: cols }, (_, j) => {
                  const fill = fills[i]?.[j], text = r[j] ?? "";
                  return (
                    <td key={j} className={cx("border border-line p-0 align-top", at.r === i && at.c === j && "outline-2 -outline-offset-2 outline-acc")} style={fill ? { background: fill } : undefined}>
                      <textarea value={text} rows={Math.min(6, text.split("\n").length)} data-cell={`${i},${j}`} onFocus={() => setAt({ r: i, c: j })}
                        onChange={(e) => set(i, j, e.target.value)} onPaste={(e) => paste(e, i, j)} onKeyDown={(e) => key(e, i, j)} aria-label={t("Case {r}, {c}", { r: i + 1, c: j + 1 })}
                        style={{ background: "transparent", border: 0, ...(fill && { color: needsWhite(fill) ? "#fff" : "#111" }) }} // en style : le fond des champs (index.css) cacherait la couleur
                        className={cx("block w-48 resize-none px-2.5 py-2 leading-snug focus-visible:outline-none", center && "text-center", i === 0 && header && "font-semibold")} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
        <Btn onClick={addRow}>+ Ligne</Btn>
        <Btn onClick={addCol}>+ Colonne</Btn>
        <label className="ml-2 flex items-center gap-1"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} /> Première ligne en titre</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={center} onChange={(e) => setCenter(e.target.checked)} /> Centrer le texte</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={zebra} onChange={(e) => setZebra(e.target.checked)} /> Une ligne sur deux grisée</label>
        <label className="flex items-center gap-1"><span className="text-dim">Bordures</span>
          <select value={borders} onChange={(e) => setBorders(e.target.value as Borders)} className="py-1">
            {BORDERS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]" data-testid="cell-colors">
        <label className="flex items-center gap-1"><span className="text-dim">Colorer</span>
          <select value={what} onChange={(e) => setWhat(e.target.value as "cell" | "row" | "col")} className="py-1">
            <option value="cell">la case choisie</option><option value="row">sa ligne</option><option value="col">sa colonne</option>
          </select>
        </label>
        {CELL_COLORS.map((c) => <button key={c} title={c} aria-label={t("Couleur {c}", { c })} className="h-6 w-6 rounded border border-line hover:border-acc" style={{ background: c }} onClick={() => paint(c)} />)}
        <input type="color" title="Autre couleur" aria-label="Autre couleur" defaultValue="#ffe08a" onChange={(e) => paint(e.target.value)} className="h-6 w-8 cursor-pointer p-0" />
        <Btn onClick={() => paint(null)}>Enlever la couleur</Btn>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[12px]">
        <label className="space-y-1"><span className="text-dim">Légende (facultative)</span><input value={caption} onChange={(e) => setCaption(e.target.value)} className="w-full px-2 py-1" /></label>
        <label className="space-y-1"><span className="text-dim">Étiquette pour y renvoyer avec @ (facultative)</span><input value={label} onChange={(e) => setLabel(e.target.value.replace(/\s+/g, "_"))} placeholder="tab:mesures" className="w-full px-2 py-1 font-mono" /></label>
      </div>
      <div className="mt-2"><LiveShot root={root} code={code} empty="" className="h-[25vh]" /></div>
      <details className="mt-2 text-[12px]"><summary className="cursor-pointer text-dim">Voir le code Typst</summary>
        <pre className="mt-1 max-h-32 overflow-auto rounded bg-raise p-2 font-mono text-[11px]" data-no-i18n data-testid="table-code">{code}</pre>
      </details>
      <div className="mt-3 flex justify-end gap-2">
        <Btn onClick={closeModal}>Annuler</Btn>
        <Btn kind="primary" onClick={() => insert(root, code + "\n")}>Insérer le tableau</Btn>
      </div>
    </Dialog>
  );
}

export function MathBuilder({ root }: { root: string }) {
  const [code, setCode] = useState("");
  const [block, setBlock] = useState(true);
  const [m, setM] = useState({ rows: 2, cols: 2, delim: "(" as "(" | "[" | "|" });
  const add = (piece: string) => setCode((c) => (c.trim() ? c.trimEnd() + " " : "") + piece);
  return (
    <Dialog title={t("Formule")} wide="full">
      <p className="mb-2 text-[12px] text-dim">Cliquez sur les boutons pour construire la formule, puis modifiez les lettres d'exemple (a, b, x…) dans la case du bas.</p>
      <div className="max-h-[34vh] space-y-3 overflow-auto pr-1">
        {MATH_GROUPS.map((g) => (
          <div key={g.name}>
            <div className="mb-1 text-[11px] font-semibold text-dim">{t(g.name)}</div>
            <div className="flex flex-wrap gap-1">
              {g.pieces.map((p) => (
                <button key={p.code} title={`${t(p.label)} : ${p.code}`} onClick={() => add(localPiece(p.code))}
                  className="min-w-9 rounded border border-line bg-raise px-2 py-1 text-[14px] hover:border-acc" data-no-i18n>{p.show}</button>
              ))}
            </div>
          </div>
        ))}
        <div>
          <div className="mb-1 text-[11px] font-semibold text-dim">Matrice</div>
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <input type="number" min={1} max={10} value={m.rows} onChange={(e) => setM({ ...m, rows: Number(e.target.value) })} aria-label="Lignes" className="w-14 px-1 py-0.5" />
            <span>×</span>
            <input type="number" min={1} max={10} value={m.cols} onChange={(e) => setM({ ...m, cols: Number(e.target.value) })} aria-label="Colonnes" className="w-14 px-1 py-0.5" />
            <select value={m.delim} onChange={(e) => setM({ ...m, delim: e.target.value as "(" | "[" | "|" })} className="py-0.5" aria-label="Délimiteurs">
              <option value="(">( )</option><option value="[">[ ]</option><option value="|">| | (déterminant)</option>
            </select>
            <Btn onClick={() => add(matrixTypst(m.rows, m.cols, m.delim))}>Ajouter la matrice</Btn>
          </div>
        </div>
      </div>
      <label className="mt-3 block space-y-1 text-[12px]">
        <span className="text-dim">Code de la formule</span>
        <textarea value={code} onChange={(e) => setCode(e.target.value)} rows={3} className="w-full px-2 py-1 font-mono text-[12px]" data-no-i18n data-testid="math-code" />
      </label>
      <div className="mt-2"><LiveShot root={root} code={wrapMath(code, block)} empty="La formule se dessine ici pendant que vous la construisez." className="h-[17vh]" /></div>
      <div className="mt-2 flex items-center gap-3 text-[12px]">
        <label className="flex items-center gap-1"><input type="radio" checked={block} onChange={() => setBlock(true)} /> Centrée sur sa ligne</label>
        <label className="flex items-center gap-1"><input type="radio" checked={!block} onChange={() => setBlock(false)} /> Dans le texte</label>
        <span className="flex-1" />
        <Btn onClick={closeModal}>Annuler</Btn>
        <Btn kind="primary" disabled={!code.trim()} onClick={() => insert(root, wrapMath(code, block))}>Insérer la formule</Btn>
      </div>
    </Dialog>
  );
}
