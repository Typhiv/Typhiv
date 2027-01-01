// Small preview of an Excel sheet or a CSV file: the part to use is chosen with the mouse, as in Excel, or by typing its rows and columns
// (asked by the user on 1 Jan 2027). Only the visible rows are drawn; a long sheet is read 1,000 rows at a time.
import { useEffect, useRef, useState } from "react";
import { api, errMsg, type DataGrid } from "../api";
import { currentLang, t } from "../i18n";
import { columnOf, inZone, letter, readZone, tidy, WHOLE, writeZone, type Zone } from "../lib/zone";
import { Btn, cx, Working } from "./ui";

const PIECE = 1000;
type Spot = { c: number | null; r: number | null };
type Drag = { from: Spot; to: Spot };

export function SheetGrid({ file, sheet, zone, onPick }: { file: string; sheet: string | null; zone: string | null; onPick: (sheet: string, zone: string | null) => void }) {
  const [grid, setGrid] = useState<DataGrid | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState(() => Math.max(1, (readZone(zone).r1 ?? 1) - 3));
  const [top, setTop] = useState(0);
  const [drag, showDrag] = useState<Drag | null>(null);
  // Read when the mouse is released: after a quick move, the last cell would not be drawn yet.
  const now = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => { now.current = d; showDrag(d); };
  const last = useRef<Spot | null>(null); // for Shift + click
  const box = useRef<HTMLDivElement>(null);
  /** Over the whole window, to see and choose more comfortably (asked by the user on 1 Jan 2027). */
  const [big, setBig] = useState(false);
  const ROW = big ? 28 : 22;
  // The same row stays at the top when the size changes.
  const resize = (b: boolean) => { const at = top / ROW; setBig(b); setTimeout(() => box.current?.scrollTo({ top: at * (b ? 28 : 22) }), 0); };
  const shrink = useRef(resize);
  shrink.current = resize;
  useEffect(() => {
    if (!big) return;
    // Esc only closes this view, not the window under it.
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); shrink.current(false); } };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [big]);
  useEffect(() => {
    let live = true;
    void api.tableGrid(file, sheet, from, currentLang()).then((g) => { if (live) { setGrid(g); setError(null); setTop(0); box.current?.scrollTo({ top: 0 }); } }).catch((e) => { if (live) setError(errMsg(e)); });
    return () => { live = false; };
  }, [file, sheet, from]);

  const span = (a: Spot, b: Spot): Zone => tidy({ c1: a.c, c2: b.c, r1: a.r, r2: b.r });
  const shown = drag ? span(drag.from, drag.to) : readZone(zone);
  const whole = !drag && !zone;
  // The mouse may be released outside the grid.
  useEffect(() => {
    if (!drag || !grid) return;
    const up = () => { const d = now.current ?? drag; last.current = d.from; setDrag(null); onPick(grid.sheet, writeZone(span(d.from, d.to))); };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  });
  if (error) return <p className="text-bad">{error}</p>;
  if (!grid) return <Working text={t("Lecture du tableau…")} />;

  const press = (s: Spot) => (e: React.MouseEvent) => {
    if (e.button) return;
    e.preventDefault();
    const a = e.shiftKey && last.current ? last.current : s;
    setDrag({ from: a, to: s });
  };
  const over = (s: Spot) => () => { const d = now.current; if (d) setDrag({ ...d, to: { c: d.from.c === null ? null : s.c ?? d.to.c, r: d.from.r === null ? null : s.r ?? d.to.r } }); };
  const first = Math.max(0, Math.floor(top / ROW) - 5), rows = grid.rows.slice(first, first + (big ? Math.ceil(window.innerHeight / ROW) + 10 : 24));
  const head = "sticky z-10 select-none border-b border-r border-line bg-raise px-1 text-center font-normal text-dim cursor-pointer hover:text-acc";
  const end = grid.lines[grid.lines.length - 1] ?? 0;
  const set = (x: Partial<Zone>) => {
    const z = writeZone({ ...readZone(zone), ...x });
    onPick(grid.sheet, z);
    const r = readZone(z).r1;
    if (x.r1 !== undefined && r && (r < (grid.lines[0] ?? 1) || r > end)) setFrom(Math.max(1, r - 3));
    else if (x.r1 !== undefined && r) box.current?.scrollTo({ top: Math.max(0, grid.lines.findIndex((n) => n >= r) - 1) * ROW });
  };
  const z = readZone(zone);
  /** Applied with Enter or on leaving the field. */
  const field = (label: string, value: string, apply: (s: string) => void, id: string) => (
    <input key={id + value} defaultValue={value} aria-label={t(label)} placeholder="…" data-testid={id} className="w-14 px-1.5 py-0.5 text-center" onFocus={(e) => e.target.select()}
      onBlur={(e) => { if (e.target.value.trim() !== value) apply(e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
  );
  const row = (s: string) => Number(/^\s*(\d{1,7})\s*$/.exec(s)?.[1] ?? 0) || null;
  return (
    <div className={big ? "fixed inset-4 z-[55] flex flex-col gap-2 rounded-lg border border-line bg-pane p-4 shadow-2xl" : "space-y-1.5"} data-testid="sheet-grid" data-big={big || undefined}>
      {grid.sheets.length > 1 && (
        <div role="tablist" aria-label={t("Feuille")} className="flex gap-1 overflow-x-auto text-[12px]" data-no-i18n>
          {grid.sheets.map((s) => (
            <button key={s} role="tab" aria-selected={s === grid.sheet} onClick={() => { if (s !== grid.sheet) { last.current = null; setFrom(1); onPick(s, null); } }}
              className={cx("shrink-0 rounded border px-2 py-0.5", s === grid.sheet ? "border-acc bg-acc/10 text-fg" : "border-line text-dim hover:text-fg")}>{s}</button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <span>Lignes</span>{field("Première ligne", String(z.r1 ?? ""), (s) => set({ r1: row(s) }), "zone-r1")}<span>à</span>{field("Dernière ligne", String(z.r2 ?? ""), (s) => set({ r2: row(s) }), "zone-r2")}
        <span className="ml-1">Colonnes</span>{field("Première colonne", z.c1 ? letter(z.c1) : "", (s) => set({ c1: columnOf(s) }), "zone-c1")}<span>à</span>{field("Dernière colonne", z.c2 ? letter(z.c2) : "", (s) => set({ c2: columnOf(s) }), "zone-c2")}
        <Btn className="ml-auto" onClick={() => resize(!big)} data-testid="sheet-big" title={big ? undefined : t("Voir la feuille en grand pour choisir plus facilement")}>{big ? "Terminé" : "⤢ Agrandir"}</Btn>
        {zone && <button className=" text-acc hover:underline" onClick={() => { last.current = null; onPick(grid.sheet, writeZone(WHOLE)); }}>Toute la feuille</button>}
      </div>
      <div ref={box} className={cx("overflow-auto rounded border border-line", big ? "min-h-0 flex-1 text-[14px]" : "max-h-56 text-[11px]")} onScroll={(e) => setTop(e.currentTarget.scrollTop)} title={t("Glissez la souris pour choisir la zone. Un clic sur une lettre ou un numéro prend toute la colonne ou la ligne.")} data-no-i18n>
        <table className="border-separate border-spacing-0">
          <thead><tr style={{ height: ROW }}>
            <th className={cx(head, "left-0 top-0 z-20")} onClick={() => onPick(grid.sheet, null)} />
            {grid.letters.map((c) => <th key={c} className={cx(head, "top-0", !whole && inZone({ ...shown, r1: null, r2: null }, c, 1) && "text-acc")} onMouseDown={press({ c, r: null })} onMouseEnter={over({ c, r: null })}>{letter(c)}</th>)}
          </tr></thead>
          <tbody>
            {first > 0 && <tr style={{ height: first * ROW }} />}
            {rows.map((cells, i) => {
              const r = grid.lines[first + i]!;
              return (
                <tr key={r} style={{ height: ROW }}>
                  <th className={cx(head, "left-0", !whole && inZone({ ...shown, c1: null, c2: null }, 1, r) && "text-acc")} onMouseDown={press({ c: null, r })} onMouseEnter={over({ c: null, r })}>{r}</th>
                  {cells.map((s, k) => {
                    const c = grid.letters[k]!;
                    return <td key={c} data-cell={letter(c) + r} onMouseDown={press({ c, r })} onMouseEnter={over({ c, r })}
                      className={cx(big ? "max-w-80" : "max-w-36", "cursor-cell select-none truncate whitespace-nowrap border-b border-r border-line px-1.5", !whole && (inZone(shown, c, r) ? "bg-acc/20" : "opacity-50"))}>{s}</td>;
                  })}
                </tr>
              );
            })}
            {first + rows.length < grid.rows.length && <tr style={{ height: (grid.rows.length - first - rows.length) * ROW }} />}
          </tbody>
        </table>
      </div>
      {(from > 1 || end < grid.last) && (
        <div className="flex items-center gap-2 text-[11px] text-dim">
          <span>{t("Lignes {a} à {b} sur {n}", { a: grid.lines[0] ?? 0, b: end, n: grid.last })}</span>
          <Btn disabled={from <= 1} onClick={() => setFrom(Math.max(1, from - PIECE))}>Lignes précédentes</Btn>
          <Btn disabled={end >= grid.last} onClick={() => setFrom(end + 1)}>Lignes suivantes</Btn>
        </div>
      )}
    </div>
  );
}
