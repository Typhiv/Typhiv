// Historique d'un fichier : ses anciennes versions (Git et sauvegardes automatiques) jour par jour, ce qui diffère
// d'aujourd'hui, et « Reprendre ce passage ». Rien n'est écrit sur le disque ici : le texte change dans l'éditeur, et Ctrl+Z l'annule.
import { useEffect, useMemo, useRef, useState } from "react";
import { getProject, toast, useStore } from "../store";
import { refuseIfReadOnly, writeRange } from "../actions";
import { api } from "../api";
import { currentLang, t } from "../i18n";
import { editors } from "../lib/bridge";
import { smallestChange, toLf } from "../lib/eol";
import { daysAgo, passages, takeBack, versionsOf, type Passage, type Version } from "../lib/file-history";
import { sideBySide } from "../lib/linediff";
import { personName } from "../lib/people";
import { isReadOnly } from "../lib/readonly";
import { closeModal, Dialog } from "./Dialog";
import { Inter, toItems } from "./DiffRows";
import { Btn, cx } from "./ui";

const dayName = (time: number) => {
  const d = daysAgo(time, Date.now());
  return d === 0 ? t("Aujourd'hui") : d === 1 ? t("Hier") : new Date(time).toLocaleDateString(currentLang(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};
const hour = (time: number) => new Date(time).toLocaleTimeString(currentLang(), { hour: "2-digit", minute: "2-digit" });

export function FileHistoryModal({ root, path }: { root: string; path: string }) {
  const prefs = useStore((s) => s.settings.prefs);
  const now = useStore((s) => s.projects[root]?.buffers[path]);
  const [list, setList] = useState<Version[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [mode, setMode] = useState<"now" | "then">("now");
  const [open, setOpen] = useState<Set<number>>(new Set());
  const scroller = useRef<HTMLDivElement>(null);
  const locked = isReadOnly(root);

  useEffect(() => {
    let gone = false;
    void Promise.all([api.gitLog(root, 200, path).catch(() => []), api.backupVersions(root, path).catch(() => [])]).then(([log, backups]) => {
      if (gone) return;
      const all = versionsOf(log, backups);
      setList(all);
      setTexts(Object.fromEntries(all.filter((v) => v.text !== undefined).map((v) => [v.key, toLf(v.text!)])));
      setSel(all[0]?.key ?? null);
    });
    return () => { gone = true; };
  }, [root, path]);

  const at = list?.findIndex((v) => v.key === sel) ?? -1;
  const before = list && at >= 0 ? list[at + 1] : undefined;
  // Versions Git : le texte n'est lu que quand on en a besoin.
  useEffect(() => {
    setOpen(new Set()); setFailed(null);
    scroller.current?.scrollTo({ top: 0 });
    let gone = false;
    for (const v of [list?.[at], before]) {
      if (!v || v.source !== "git" || texts[v.key] !== undefined) continue;
      api.gitFileAt(root, v.key, path).then((x) => { if (!gone) setTexts((o) => ({ ...o, [v.key]: toLf(x) })); })
        .catch(() => { if (!gone) { if (v.key === sel) setFailed(v.key); else setTexts((o) => ({ ...o, [v.key]: "" })); } });
    }
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, list]);

  const text = sel ? texts[sel] : undefined;
  const [left, right] = mode === "now" ? [text, now] : [before ? texts[before.key] : "", text];
  const rows = useMemo(() => (left === undefined || right === undefined ? null : sideBySide(left, right)), [left, right]);
  const { items } = useMemo(() => toItems(rows ?? [], open), [rows, open]);
  const starts = useMemo(() => new Map(rows ? passages(rows).map((p) => [rows[p.at], p]) : []), [rows]);

  const change = (c: { from: number; to: number; insert: string }) => {
    if (now === undefined || refuseIfReadOnly(root)) return;
    // Le texte vient de changer dans l'éditeur : la comparaison affichée ne correspond plus, rien n'est touché.
    const p = getProject(root), h = editors[root];
    if ((p?.active === path && h ? h.getText() : p?.buffers[path]) !== now) return;
    void writeRange(root, path, now, c);
  };
  const takeOne = (p: Passage) => { if (now !== undefined) { change(takeBack(now, p)); toast("success", "Passage repris. Ctrl+Z dans l'éditeur l'annule."); } };
  const takeAll = () => { if (now !== undefined && text !== undefined) { change(smallestChange(now, text)); toast("success", "Ancienne version du fichier reprise. Ctrl+Z dans l'éditeur l'annule."); } };

  const step = (d: number) => { const v = list?.[at + d]; if (v) setSel(v.key); };
  const cell = "whitespace-pre-wrap break-words px-1.5 [overflow-wrap:anywhere]";
  const canTake = mode === "now" && !locked;
  return (
    <Dialog title={t("Historique de {file}", { file: path })} wide>
      {list?.length === 0 ? (
        <p className="text-dim">Aucune ancienne version de ce fichier pour l'instant. Typhiv en garde une à chaque version Git, et à chaque sauvegarde automatique (Outils, « Sauvegardes »).</p>
      ) : (
        <div className="flex gap-2" data-testid="file-history">
          <div className="max-h-[66vh] w-56 shrink-0 overflow-auto rounded bg-bg p-1 text-[12px]" role="listbox" aria-label={t("Versions du fichier")} tabIndex={0}
            onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); step(1); } if (e.key === "ArrowUp") { e.preventDefault(); step(-1); } }}>
            {list === null && <div className="p-1 text-dim">Chargement…</div>}
            {list?.map((v, k) => {
              const day = dayName(v.time);
              return (
                <div key={v.key}>
                  {(k === 0 || dayName(list[k - 1]!.time) !== day) && <div className="px-1.5 pb-0.5 pt-2 text-[11px] font-semibold text-dim" data-no-i18n>{day}</div>}
                  <button role="option" aria-selected={sel === v.key} onClick={() => setSel(v.key)} className={cx("w-full rounded px-1.5 py-1 text-left", sel === v.key ? "bg-raise" : "hover:bg-raise/60")}>
                    <span className="tabular-nums text-dim" data-no-i18n>{hour(v.time)} </span>
                    {v.source === "git" ? <span data-no-i18n>{v.title}</span> : <span className="text-dim">Sauvegarde automatique</span>}
                    {v.who && <span className="block text-[11px] text-dim" data-no-i18n>{personName(prefs, v.who, "")}</span>}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px]">
              <div className="flex rounded border border-line p-0.5" role="radiogroup" aria-label={t("Comparer avec")}>
                {([["now", "Différences avec aujourd'hui"], ["then", "Ce qui a changé ce jour-là"]] as const).map(([m, label]) => (
                  <button key={m} role="radio" aria-checked={mode === m} onClick={() => { setMode(m); setOpen(new Set()); }} className={cx("rounded px-2 py-0.5", mode === m ? "bg-acc text-[var(--on-acc)]" : "text-dim hover:text-fg")}>{label}</button>
                ))}
              </div>
              <span className="flex-1" />
              {canTake && starts.size > 0 && <Btn onClick={takeAll} title="Remplace tout le texte du fichier par cette version (Ctrl+Z pour annuler)">Reprendre tout le fichier</Btn>}
            </div>
            <div className="mb-1 grid grid-cols-2 text-[11px] text-dim">
              <span>{mode === "now" ? "Cette ancienne version" : "La version d'avant"}</span><span className="pl-2">{mode === "now" ? "Le texte d'aujourd'hui" : "Cette version"}</span>
            </div>
            <div ref={scroller} className="max-h-[58vh] overflow-auto rounded bg-bg font-mono text-[12px]" data-no-i18n data-testid="file-history-diff">
              {failed ? <div className="p-2 text-dim">{t("Cette version ne contient pas ce fichier (il a été supprimé).")}</div>
                : !rows ? <div className="p-2 text-dim">{t("Chargement…")}</div>
                : starts.size === 0 && <div className="p-2 text-dim">{mode === "now" ? t("Identique au texte d'aujourd'hui.") : t("Aucune différence avec la version d'avant.")}</div>}
              {rows && starts.size > 0 && items.map((it) => it.kind === "fold" ? (
                <button key={"f" + it.id} className="block w-full bg-raise/60 py-0.5 text-center text-[11px] text-dim hover:text-fg" onClick={() => setOpen(new Set(open).add(it.id))}>
                  ⋯ {t("{n} lignes identiques (cliquer pour afficher)", { n: it.rows.length })}
                </button>
              ) : (
                <div key={it.i}>
                  {canTake && starts.has(it.row) && (
                    <div className="border-t border-line bg-raise/40 px-1.5 py-1 font-sans">
                      <Btn onClick={() => takeOne(starts.get(it.row)!)} title={t("Remet ce passage comme il était, sans toucher au reste")}>{t("↩ Reprendre ce passage")}</Btn>
                    </div>
                  )}
                  <div className="grid grid-cols-2">
                    <div className={cx(cell, it.row.kind === "del" || it.row.kind === "mod" ? "bg-bad/15" : "")}><span className="mr-2 inline-block w-8 select-none text-right text-dim">{it.row.ln ?? ""}</span>{it.row.kind === "mod" ? <Inter a={it.row.left ?? ""} b={it.row.right ?? ""} side="l" /> : it.row.left ?? ""}</div>
                    <div className={cx(cell, "border-l border-line", it.row.kind === "add" || it.row.kind === "mod" ? "bg-ok/15" : "")}><span className="mr-2 inline-block w-8 select-none text-right text-dim">{it.row.rn ?? ""}</span>{it.row.kind === "mod" ? <Inter a={it.row.left ?? ""} b={it.row.right ?? ""} side="r" /> : it.row.right ?? ""}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="mt-3 flex justify-end"><Btn onClick={closeModal}>Fermer</Btn></div>
    </Dialog>
  );
}
