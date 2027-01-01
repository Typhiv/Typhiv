// Ready-made charts suggested by the AI, in the "Chart" window. Nothing is sent before the click.
import { useEffect, useMemo, useRef, useState } from "react";
import { chartAi, chartIdeas, type DrawnIdea } from "../actions";
import { errMsg, type DataTable } from "../api";
import { t } from "../i18n";
import { IDEA_ROWS } from "../lib/chart-ai";
import { CHART_TYPES, type ChartOptions } from "../lib/charts";
import { Btn, cx } from "./ui";

export function ChartIdeas({ root, table, onPick }: { root: string; table: DataTable; onPick: (o: ChartOptions) => void }) {
  const service = chartAi(root);
  const [wish, setWish] = useState("");
  const [ideas, setIdeas] = useState<DrawnIdea[]>([]);
  const [chosen, setChosen] = useState<DrawnIdea | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const job = useRef<AbortController | null>(null);
  const stop = () => { job.current?.abort(); job.current = null; setBusy(false); };
  // Another table: these suggestions are about the old one.
  useEffect(() => { setIdeas([]); setChosen(null); setError(null); return stop; }, [table]);
  const urls = useMemo(() => ideas.map((i) => URL.createObjectURL(new Blob([i.svg], { type: "image/svg+xml" }))), [ideas]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  if (!service) return null;
  const ask = async () => {
    stop();
    const me = new AbortController();
    job.current = me;
    setBusy(true); setError(null);
    try { const got = await chartIdeas(root, table, wish, me.signal); if (job.current === me) { setIdeas(got); setChosen(null); } }
    catch (e) { if (job.current === me) setError(t(errMsg(e).split("\n--\n")[0]!)); }
    finally { if (job.current === me) { job.current = null; setBusy(false); } }
  };
  return (
    <div className="space-y-2 rounded border border-line p-2" data-testid="chart-ideas">
      <div className="flex items-center gap-2">
        <input value={wish} onChange={(e) => setWish(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !busy) void ask(); }} placeholder={t("Ce que vous voulez montrer (facultatif)")} aria-label={t("Ce que vous voulez montrer (facultatif)")}
          className="min-w-0 flex-1 px-2 py-1" data-testid="chart-wish" />
        {busy ? <Btn onClick={stop}>Arrêter</Btn> : <Btn kind="primary" onClick={() => void ask()} data-testid="chart-ask">✨ Proposition de l'IA</Btn>}
      </div>
      {busy ? (
        <p role="status" className="flex items-center gap-2 text-[12px]"><span aria-hidden className="size-4 animate-spin rounded-full border-2 border-acc/30 border-t-acc motion-reduce:animate-none" />{t("L'IA regarde votre tableau…")}</p>
      ) : !ideas.length && !error && <p className="text-[11px] text-dim">{t("Envoie à {service} le nom des colonnes et les {n} premières lignes au plus, rien d'autre du projet.", { service, n: IDEA_ROWS })}</p>}
      {error && <p role="alert" className="text-[12px] text-bad">{error}</p>}
      {ideas.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {ideas.map((i, k) => (
            <button key={k} data-testid="chart-idea" onClick={() => { setChosen(i); onPick(i.o); }} className={cx("rounded border p-1.5 text-left hover:border-acc", chosen === i ? "border-acc ring-2 ring-acc/50" : "border-line")}>
              <span className="grid h-24 place-items-center overflow-hidden rounded bg-white p-1"><img src={urls[k]} alt="" className="max-h-full max-w-full object-contain" /></span>
              <span className="mt-1 block text-[12px] font-medium">{t(CHART_TYPES.find((x) => x.id === i.o.type)!.label)}</span>
              {i.why && <span className="block text-[11px] text-dim" data-no-i18n>{i.why}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
