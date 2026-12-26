// "Reference map" window: on the left the parts of the document, on the right the figures, tables and formulas they mention.
import { useEffect, useMemo, useState } from "react";
import { api, errMsg, type RefMap, type RefReport } from "../api";
import { goTo, loadRefs, requestOf } from "../actions";
import { t } from "../i18n";
import { KIND_ICON, mapView } from "../lib/ref-map";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

const ROW = 34, GAP = 130;

export function RefMapModal({ root }: { root: string }) {
  const [m, setM] = useState<RefMap | null>(null);
  const [missing, setMissing] = useState<RefReport["missing"]>([]);
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState<{ side: "part" | "target"; i: number } | null>(null);
  useEffect(() => {
    const req = requestOf(root);
    if (!req) return setError(t("Aucun fichier .typ à compiler."));
    let live = true;
    api.refMap(root, req.main, req.overlay).then((r) => { if (live) setM(r); }).catch((e) => { if (live) setError(errMsg(e)); });
    void loadRefs(root, true).then((r) => { if (live && r) setMissing(r.missing); });
    return () => { live = false; };
  }, [root]);
  const v = useMemo(() => (m ? mapView(m) : null), [m]);
  const go = (x: { file: string; line: number }) => { closeModal(); void goTo(root, x.file, x.line); };

  if (!m || !v) return <Dialog title="Carte des renvois" wide>{error ? <p role="alert" className="text-bad">{error}</p> : <p>Lecture du document…</p>}</Dialog>;
  const title = (i: number) => m.targets[i]!.title || (m.targets[i]!.label ? "@" + m.targets[i]!.label : t("(sans légende)"));
  const active = (l: RefMap["links"][number]) => !on || (on.side === "part" ? l.part === on.i : l.target === on.i);
  const lit = (side: "part" | "target", i: number) => !on || (on.side === side ? on.i === i : m.links.some((l) => active(l) && (side === "part" ? l.part : l.target) === i));
  const rows = Math.max(v.parts.length, v.targets.length);
  const problems = missing.length + v.unused.length + v.unlabeled.length;
  const item = "flex w-full items-center gap-2 truncate rounded px-2 text-left text-[12px] hover:bg-raise";
  const issue = (key: string, x: { file: string; line: number }, name: string, text: string) => (
    <button key={key} className={item + " py-1"} onClick={() => go(x)}><b className="truncate" data-no-i18n>{name}</b><span className="shrink-0 text-dim">{text}</span><span className="ml-auto shrink-0 font-mono text-[11px] text-dim" data-no-i18n>{x.file}:{x.line}</span></button>
  );
  return (
    <Dialog title="Carte des renvois" wide="full">
      <div className="space-y-3 text-[13px]" data-testid="ref-map">
        {!v.targets.length && !missing.length ? (
          <p>{t("Pas encore de figure ni de tableau dans ce document. Donnez une étiquette à une figure, par exemple <fig:carte>, puis parlez-en dans le texte avec @fig:carte.")}</p>
        ) : problems > 0 ? (
          <details open className="rounded border border-warn/50 p-2" data-testid="ref-map-problems">
            <summary className="cursor-pointer font-medium">{problems === 1 ? t("1 point à regarder") : t("{n} points à regarder", { n: problems })}</summary>
            <div className="mt-1 max-h-40 overflow-auto">
              {missing.map(([k, file, line], i) => issue("m" + i, { file, line }, "@" + k, t("n'existe pas")))}
              {v.unused.map((i) => issue("u" + i, m.targets[i]!, title(i), t("le texte n'en parle jamais")))}
              {v.unlabeled.map((i) => issue("l" + i, m.targets[i]!, title(i), t("n'a pas d'étiquette : impossible d'y renvoyer")))}
            </div>
          </details>
        ) : <p className="text-ok">✓ Le texte parle de chaque figure et de chaque tableau, et tous les renvois existent.</p>}
        {m.links.length > 0 && (
          <div className="max-h-[52vh] overflow-auto rounded border border-line p-3" onMouseLeave={() => setOn(null)}>
            <div className="mb-1 grid text-[11px] font-semibold uppercase tracking-wide text-dim" style={{ gridTemplateColumns: `1fr ${GAP}px 1fr` }}><span>Parties du texte</span><span className="text-center">parlent de</span><span>Figures, tableaux, formules</span></div>
            <div className="grid" style={{ gridTemplateColumns: `1fr ${GAP}px 1fr`, height: rows * ROW }}>
              <div className="min-w-0">
                {v.parts.map((i) => (
                  <button key={i} style={{ height: ROW, paddingLeft: 8 + Math.max(0, m.parts[i]!.level - 1) * 14 }} className={cx(item, !lit("part", i) && "opacity-30")}
                    onMouseEnter={() => setOn({ side: "part", i })} onFocus={() => setOn({ side: "part", i })} onClick={() => go(m.parts[i]!)} title={`${m.parts[i]!.file}:${m.parts[i]!.line}`}>
                    <span className="truncate" data-no-i18n>{m.parts[i]!.title || t("Début du document")}</span>
                  </button>
                ))}
              </div>
              <svg width={GAP} height={rows * ROW} aria-hidden>
                {m.links.map((l, k) => {
                  const a = v.parts.indexOf(l.part) * ROW + ROW / 2, b = v.targets.indexOf(l.target) * ROW + ROW / 2;
                  return <path key={k} d={`M0 ${a} C${GAP / 2} ${a} ${GAP / 2} ${b} ${GAP} ${b}`} fill="none" stroke="currentColor" className="text-acc" strokeWidth={Math.min(1 + l.count * 0.7, 5)} opacity={active(l) ? (on ? 1 : 0.55) : 0.08} />;
                })}
              </svg>
              <div className="min-w-0">
                {v.targets.map((i) => (
                  <button key={i} style={{ height: ROW }} className={cx(item, !lit("target", i) && "opacity-30")} onMouseEnter={() => setOn({ side: "target", i })} onFocus={() => setOn({ side: "target", i })} onClick={() => go(m.targets[i]!)}
                    title={`${m.targets[i]!.file}:${m.targets[i]!.line}`}>
                    <span aria-hidden className="w-5 shrink-0 text-center text-acc" data-no-i18n>{KIND_ICON[m.targets[i]!.kind]}</span>
                    <span className="truncate" data-no-i18n>{title(i)}</span>
                    {v.unused.includes(i) && <span className="ml-auto shrink-0 text-warn">aucun renvoi</span>}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <p className="text-[11px] text-dim">Passez la souris sur une ligne pour voir ses liens. Un clic ouvre l'endroit dans le code. Les figures créées par vos propres fonctions ou par un paquet n'apparaissent pas.</p>
      </div>
      <div className="mt-3 flex justify-end"><Btn onClick={closeModal}>Fermer</Btn></div>
    </Dialog>
  );
}
