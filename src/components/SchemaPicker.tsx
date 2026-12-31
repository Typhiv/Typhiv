// "Diagram" window ("/" menu), like SmartArt graphics: categories on the left, diagrams in the middle, large preview
// on the right with its description, the text to type (one line per item) and the colours. Each preview is compiled
// by Typst (nothing is written); "Insert" is only possible if the diagram compiles.
import { useEffect, useMemo, useState } from "react";
import { api, errMsg } from "../api";
import { ensureSchemas, settleCursor } from "../actions";
import { t } from "../i18n";
import { editors } from "../lib/bridge";
import { DEFAULT_COLORS, inCategory, SCHEMA_CATEGORIES, SCHEMA_COLORS, SCHEMA_SWATCHES, schemaCode, schemaInsert, SCHEMAS, type SchemaDef } from "../lib/schemas";
import { getProject } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

type Shot = { url: string } | { error: string };
const shots = new Map<string, Promise<Shot>>();

/** Image of a diagram (kept: thumbnails are only compiled once). */
function shot(root: string, code: string): Promise<Shot> {
  const key = root + "\n" + code;
  let p = shots.get(key);
  if (!p) {
    p = api.schemaPreview(root, code)
      .then((r) => ({ url: URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" })) }))
      .catch((e) => ({ error: errMsg(e) }));
    shots.set(key, p);
  }
  return p;
}

function useShot(root: string, code: string | null, delay = 0): Shot | null {
  const [s, setS] = useState<{ code: string; shot: Shot } | null>(null);
  useEffect(() => {
    if (!code) return;
    let live = true;
    const go = () => void shot(root, code).then((r) => { if (live) setS({ code, shot: r }); });
    const id = delay ? setTimeout(go, delay) : (go(), 0);
    return () => { live = false; if (id) clearTimeout(id); };
  }, [root, code, delay]);
  return s?.shot ?? null;
}

/** Example in the interface language (the indented lines of an organisation chart keep their indentation). */
const example = (d: SchemaDef) => d.example.map((l) => l.match(/^ */)![0] + t(l.trim())).join("\n");

function Thumb({ root, def, on, pick, insert }: { root: string; def: SchemaDef; on: boolean; pick: () => void; insert: () => void }) {
  const s = useShot(root, useMemo(() => schemaCode(def, example(def)), [def]));
  return (
    <button role="option" aria-selected={on} data-testid={`schema-${def.id}`} title={t(def.label)}
      className={cx("flex flex-col items-stretch rounded border p-1.5 text-left hover:border-acc", on ? "border-acc ring-2 ring-acc/50" : "border-line")}
      onClick={pick} onDoubleClick={() => { pick(); setTimeout(insert, 0); }}>
      <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded bg-white p-1">
        {s && "url" in s ? <img src={s.url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-neutral-400">{s ? "—" : "…"}</span>}
      </div>
      <div className="mt-1 truncate text-[12px] font-medium">{t(def.label)}</div>
    </button>
  );
}

export function SchemaPicker({ root }: { root: string }) {
  // A diagram may have been edited since last time: the thumbnails are redone at each opening.
  useState(() => { for (const p of shots.values()) void p.then((s) => { if ("url" in s) URL.revokeObjectURL(s.url); }); shots.clear(); });
  const [cat, setCat] = useState<string | null>(null);
  const [def, setDef] = useState<SchemaDef>(SCHEMAS[0]!);
  const [text, setText] = useState(() => example(SCHEMAS[0]!));
  const [edited, setEdited] = useState(false);
  const [colors, setColors] = useState(DEFAULT_COLORS);
  const code = schemaCode(def, text, colors);
  const big = useShot(root, code, 250);
  const ok = !!code && !!big && "url" in big;

  /** Other diagram: the text typed is kept (otherwise the new diagram's example). */
  const choose = (d: SchemaDef) => {
    setDef(d);
    if (!edited) setText(example(d));
  };

  const insert = () => {
    const h = editors[root];
    const c = schemaCode(def, text, colors);
    if (!h || !c) return;
    settleCursor(root);
    const cur = h.cursor();
    const line = h.getText().split("\n")[cur.line - 1] ?? "";
    h.insert(schemaInsert(c, line.slice(0, Math.max(0, cur.column - 1))));
    closeModal();
    const file = getProject(root)?.active;
    if (file) void ensureSchemas(root, file, def.fn);
    setTimeout(() => h.focus(), 0);
  };

  const list = inCategory(cat);
  return (
    <Dialog title={t("Choisir un schéma")} wide="full">
      <div className="grid h-[68vh] min-h-[420px] grid-cols-[150px_1fr_minmax(260px,34%)] gap-3" data-testid="schema-picker">
        {/* Categories */}
        <nav className="flex flex-col gap-0.5 overflow-auto border-r border-line pr-2" aria-label={t("Catégories")}>
          {[null, ...SCHEMA_CATEGORIES].map((c) => (
            <button key={c ?? "*"} data-testid={`schema-cat-${c ?? "tous"}`}
              className={cx("rounded px-2 py-1.5 text-left text-[13px]", cat === c ? "bg-acc/15 font-semibold text-acc" : "hover:bg-pane")}
              onClick={() => { setCat(c); const first = inCategory(c)[0]; if (first && !inCategory(c).includes(def)) choose(first); }}>
              {c ? t(c) : t("Tous")}
            </button>
          ))}
        </nav>
        {/* Diagrams */}
        <div className="overflow-auto pr-1">
          <div className="mb-2 text-[13px] font-semibold">{cat ? t(cat) : t("Tous")}</div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2" role="listbox" aria-label={t("Schémas")}>
            {list.map((d) => <Thumb key={d.id} root={root} def={d} on={d.id === def.id} pick={() => choose(d)} insert={insert} />)}
          </div>
        </div>
        {/* Preview, description, text, colours */}
        <div className="flex min-w-0 flex-col gap-2 overflow-auto border-l border-line pl-3">
          <div className="grid aspect-[16/10] place-items-center overflow-hidden rounded border border-line bg-white p-2" data-testid="schema-preview">
            {big && "url" in big ? <img src={big.url} alt={t(def.label)} className="max-h-full max-w-full object-contain" />
              : big && "error" in big ? <span className="p-2 text-[12px] text-red-600" data-testid="schema-error">{big.error}</span>
              : <span className="text-[12px] text-neutral-400">…</span>}
          </div>
          <div className="text-[14px] font-semibold">{t(def.label)}</div>
          <p className="text-[12px] leading-snug text-dim">{t(def.description)}</p>
          <label className="mt-1 text-[12px] font-medium" htmlFor="schema-text">
            {def.tree ? t("Texte : une ligne par case, décalez avec des espaces pour mettre une case sous une autre") : t("Texte : une ligne par élément")}
          </label>
          <textarea id="schema-text" data-testid="schema-text" data-writing spellCheck={false}
            className="min-h-28 flex-1 resize-none rounded border border-line bg-pane p-2 font-mono text-[12px]"
            value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }}
            onKeyDown={(e) => {
              // Tab indents the line (organisation chart) instead of leaving the field.
              if (e.key !== "Tab" || !def.tree) return;
              e.preventDefault();
              const el = e.currentTarget, a = el.selectionStart, start = text.lastIndexOf("\n", a - 1) + 1;
              const next = e.shiftKey ? (text.slice(start, start + 2) === "  " ? text.slice(0, start) + text.slice(start + 2) : text) : text.slice(0, start) + "  " + text.slice(start);
              setText(next); setEdited(true);
              const d = next.length - text.length;
              requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = Math.max(start, a + d); });
            }} />
          <div className="text-[12px] font-medium">{t("Couleurs")}</div>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Couleurs")}>
            {SCHEMA_COLORS.map((c) => (
              <button key={c} role="radio" aria-checked={colors === c} title={t(SCHEMA_SWATCHES[c]!.label)} data-testid={`schema-color-${c}`}
                className={cx("flex h-7 w-14 overflow-hidden rounded border-2", colors === c ? "border-acc" : "border-transparent")}
                onClick={() => setColors(c)}>
                {SCHEMA_SWATCHES[c]!.colors.map((x) => <span key={x} className="h-full flex-1" style={{ background: x }} />)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span className="flex-1 text-[11px] text-dim">{t("Le fichier qui dessine ce schéma va dans le dossier « schema » du projet : couleurs, tailles, détails, tout y est modifiable.")}</span>
        <Btn onClick={closeModal}>Annuler</Btn>
        <Btn kind="primary" disabled={!ok} onClick={insert} data-testid="schema-insert">{t("Insérer le schéma")}</Btn>
      </div>
    </Dialog>
  );
}
