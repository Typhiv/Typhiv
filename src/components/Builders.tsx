// Fenêtres « Tableau » et « Formule » : remplir une grille (ou y coller depuis Excel) et cliquer sur des boutons,
// sans connaître le code Typst. Le code produit est montré avant d'être inséré à l'endroit du curseur.
import { useMemo, useState } from "react";
import { editors } from "../lib/bridge";
import { MATH_GROUPS, matrixTypst, wrapMath } from "../lib/math-builder";
import { parseTsv, tableTypst } from "../lib/table-builder";
import { t } from "../i18n";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

const insert = (root: string, code: string) => {
  const h = editors[root];
  if (!h) return;
  h.insert(code);
  closeModal();
  setTimeout(() => h.focus(), 0);
};

export function TableBuilder({ root, initial }: { root: string; initial?: string[][] }) {
  const [rows, setRows] = useState<string[][]>(initial?.length ? initial : [["", "", ""], ["", "", ""], ["", "", ""]]);
  const [header, setHeader] = useState(true);
  const [caption, setCaption] = useState("");
  const [label, setLabel] = useState("");
  const [center, setCenter] = useState(false);
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const code = useMemo(() => tableTypst(rows, { header, caption, label: label ? (label.startsWith("tab:") ? label : "tab:" + label) : "", align: center ? "center" : "left" }), [rows, header, caption, label, center]);
  const set = (i: number, j: number, v: string) => setRows((rs) => rs.map((r, a) => (a === i ? r.map((c, b) => (b === j ? v : c)) : r)));
  const addRow = () => setRows((rs) => [...rs, Array(cols).fill("")]);
  const addCol = () => setRows((rs) => rs.map((r) => [...r, ""]));
  const delRow = (i: number) => setRows((rs) => (rs.length > 1 ? rs.filter((_, a) => a !== i) : rs));
  const delCol = (j: number) => setRows((rs) => (cols > 1 ? rs.map((r) => r.filter((_, b) => b !== j)) : rs));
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
  return (
    <Dialog title={t("Tableau")} wide="full">
      <p className="mb-2 text-[12px] text-dim">Remplissez les cases, ou collez directement un tableau copié depuis Excel, LibreOffice ou Google Sheets dans une case.</p>
      <div className="max-h-[45vh] overflow-auto rounded border border-line" data-testid="table-grid">
        <table className="border-collapse text-[12px]">
          <thead>
            <tr>
              <th />
              {Array.from({ length: cols }, (_, j) => (
                <th key={j} className="px-1 text-[10px] font-normal text-dim">
                  <button title="Supprimer cette colonne" aria-label={t("Supprimer la colonne {n}", { n: j + 1 })} className="hover:text-bad" onClick={() => delCol(j)}>✕</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="px-1 text-[10px] text-dim">
                  <button title="Supprimer cette ligne" aria-label={t("Supprimer la ligne {n}", { n: i + 1 })} className="hover:text-bad" onClick={() => delRow(i)}>✕</button>
                </td>
                {Array.from({ length: cols }, (_, j) => (
                  <td key={j} className="border border-line p-0">
                    <input value={r[j] ?? ""} onChange={(e) => set(i, j, e.target.value)} onPaste={(e) => paste(e, i, j)} aria-label={t("Case {r}, {c}", { r: i + 1, c: j + 1 })}
                      className={cx("w-32 border-0 bg-transparent px-1.5 py-1", i === 0 && header && "font-semibold")} />
                  </td>
                ))}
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
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[12px]">
        <label className="space-y-1"><span className="text-dim">Légende (facultative)</span><input value={caption} onChange={(e) => setCaption(e.target.value)} className="w-full px-2 py-1" /></label>
        <label className="space-y-1"><span className="text-dim">Étiquette pour y renvoyer avec @ (facultative)</span><input value={label} onChange={(e) => setLabel(e.target.value.replace(/\s+/g, "_"))} placeholder="tab:mesures" className="w-full px-2 py-1 font-mono" /></label>
      </div>
      <pre className="mt-2 max-h-32 overflow-auto rounded bg-raise p-2 font-mono text-[11px]" data-no-i18n data-testid="table-code">{code}</pre>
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
      <div className="max-h-[42vh] space-y-3 overflow-auto pr-1">
        {MATH_GROUPS.map((g) => (
          <div key={g.name}>
            <div className="mb-1 text-[11px] font-semibold text-dim">{t(g.name)}</div>
            <div className="flex flex-wrap gap-1">
              {g.pieces.map((p) => (
                <button key={p.code} title={`${t(p.label)} : ${p.code}`} onClick={() => add(p.code)}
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
