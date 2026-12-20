// Relecture : fenêtre « Proposer une correction » et liste des corrections en attente (en haut du panneau Commentaires).
import { Fragment, useEffect, useState } from "react";
import { clearAiRemarks, closeAiReview, continueAiReview, decideSuggestion, isMySuggestion, refuseIfReadOnly, reportAiAnswer, showSuggestion, startAiReview, stopAiReview, suggest, textOf } from "../actions";
import type { Suggestion } from "../api";
import { t } from "../i18n";
import { seconds } from "../lib/ai";
import { isAiRemark, isPlain, KIND_NAMES } from "../lib/ai-remarks";
import { editors } from "../lib/bridge";
import { placeSuggestion } from "../lib/suggestions";
import { toast, useStore, type Project } from "../store";
import { closeModal, Dialog } from "./Dialog";
import { Btn, Field, timeAgo } from "./ui";

/** Ouvre la fenêtre avec le passage choisi dans l'éditeur (ou le paragraphe du curseur). */
export function openSuggest(root: string) {
  if (refuseIfReadOnly(root)) return;
  const file = useStore.getState().projects[root]?.active;
  const p = editors[root]?.passage();
  if (!file || !p) return void toast("info", "Sélectionnez d'abord le passage à corriger dans le texte (ou placez le curseur dans son paragraphe).");
  useStore.setState({ modal: { type: "suggest", root, file, ...p } });
}

export function SuggestModal({ root, file, before, pre, post, line }: { root: string; file: string; before: string; pre: string; post: string; line: number }) {
  const [after, setAfter] = useState(before);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { if (await suggest(root, { file, before, after, pre, post, note: note.trim() })) closeModal(); } finally { setBusy(false); }
  };
  return (
    <Dialog title="Proposer une correction" wide>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (after !== before && !busy) void submit(); }}>
        <p className="text-[12px] text-dim">Le texte n'est pas modifié : votre correction s'affiche dessus, et l'auteur l'accepte ou la refuse. <span className="font-mono" data-no-i18n>{file}:{line}</span></p>
        <Field label="Texte proposé (effacez tout pour proposer une suppression)">
          <textarea autoFocus value={after} onChange={(e) => setAfter(e.target.value)} rows={Math.min(14, Math.max(4, before.split("\n").length + Math.round(before.length / 90)))} className="w-full resize-y px-2 py-1.5 font-mono text-[12px]" />
        </Field>
        <Field label="Pourquoi (facultatif)"><input value={note} onChange={(e) => setNote(e.target.value)} className="w-full px-2 py-1.5" /></Field>
        <div className="flex justify-end gap-2">
          <Btn type="button" kind="ghost" onClick={closeModal}>Annuler</Btn>
          <Btn type="submit" kind="primary" disabled={after === before || busy}>Proposer</Btn>
        </div>
      </form>
    </Dialog>
  );
}

/** Relecture de tout le document par l'IA : bouton, avancement, résultat. Absente tant que l'assistant IA n'est pas activé. */
function AiReview({ root }: { root: string }) {
  const on = useStore((s) => s.settings.prefs["aiEnabled"] === true);
  const run = useStore((s) => s.aiReview[root]);
  const busy = run?.state === "running";
  const [, tick] = useState(0);
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (!busy) return; const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, [busy]);
  if (!on && !run) return null;
  const start = () => { setAsking(true); void startAiReview(root).finally(() => setAsking(false)); };
  if (!run) return <Btn className="w-full" disabled={asking} data-testid="ai-review" title="Phrases incompréhensibles, passages hors contexte, soucis de logique, contradictions. Votre texte ne change pas." onClick={start}>✨ Faire relire le document par l'IA…</Btn>;
  return (
    <div className="space-y-1 rounded border border-line px-2 py-1.5 text-[12px]" data-testid="ai-review-run">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 font-medium">{busy ? t("✨ L'IA relit : partie {part} sur {total}", { part: run.part, total: run.total }) : run.state === "done" ? "✨ Relecture terminée" : run.state === "stopped" ? "✨ Relecture arrêtée" : "✨ Relecture interrompue"}</span>
        {busy ? <><span className="text-[11px] text-dim" data-no-i18n>{seconds(Date.now() - run.since)}</span><Btn onClick={() => stopAiReview(root)}>■ Arrêter</Btn></>
          : <button className="text-dim hover:text-fg" aria-label="Fermer" title="Fermer" onClick={() => closeAiReview(root)}>✕</button>}
      </div>
      {busy && <div className="h-1 overflow-hidden rounded bg-raise"><div className="h-full bg-acc transition-[width]" style={{ width: `${((run.part - 1) / run.total) * 100}%` }} /></div>}
      <p className="text-[11px] text-dim">{run.found ? t("{n} remarque(s) trouvée(s)", { n: run.found }) : busy ? "Vous pouvez continuer à écrire pendant ce temps." : "Aucune remarque trouvée."}</p>
      {run.dropped > 0 && <p className="text-[11px] text-dim">{t("{n} remarque(s) écartée(s) : le passage cité n'est pas dans votre texte.", { n: run.dropped })}</p>}
      {run.error && <p className="break-words text-[11px] text-bad">{run.error.split("\n--\n")[0]}</p>}
      {(run.state === "failed" || run.state === "stopped") && <Btn kind="primary" onClick={() => void continueAiReview(root)}>{t("Continuer (partie {part} sur {total})", { part: run.part, total: run.total })}</Btn>}
      {run.state === "done" && <button className="text-[11px] text-acc hover:underline" disabled={asking} onClick={start}>↻ Relire de nouveau</button>}
    </div>
  );
}

const NONE: Suggestion[] = [];
type Place = number | "missing" | "done" | "gone";

export function SuggestionList({ project }: { project: Project }) {
  const root = project.root;
  const list = useStore((s) => s.suggestions[root]) ?? NONE;
  const team = list.filter((s) => !isAiRemark(s)), remarks = list.filter(isAiRemark);
  const [where, setWhere] = useState<Record<string, Place>>({});
  useEffect(() => {
    let alive = true;
    void Promise.all([...new Set(list.map((s) => s.file))].map(async (f) => [f, await textOf(root, f)] as const)).then((texts) => {
      if (!alive) return;
      const map = new Map(texts);
      setWhere(Object.fromEntries(list.map((s) => {
        const text = map.get(s.file);
        if (text === null || text === undefined) return [s.id, "gone"];
        const at = placeSuggestion(text, s);
        return [s.id, typeof at === "string" ? at : text.slice(0, at.from).split("\n").length];
      })));
    });
    return () => { alive = false; };
  }, [root, list, project.buffers]);
  return (
    <section className="space-y-1.5" data-testid="suggestions">
      <Btn className="w-full" title="Sélectionnez un passage dans le texte, puis cliquez ici" onClick={() => openSuggest(root)}>✎ Proposer une correction…</Btn>
      <AiReview root={root} />
      {team.length > 0 && <div className="text-[11px] text-dim">{t("{n} correction(s) proposée(s)", { n: team.length })}</div>}
      {[...team, ...remarks].map((s, i) => {
        const at = where[s.id], mine = isMySuggestion(s), lost = at === "missing" || at === "gone";
        const ai = isAiRemark(s) ? s : null, plain = isPlain(s);
        return (<Fragment key={s.id}>
          {i === team.length && <div className="flex items-center gap-2 pt-1 text-[11px] text-dim"><span className="flex-1">{t("✨ {n} remarque(s) de l'IA, sur cet ordinateur seulement", { n: remarks.length })}</span>
            {remarks.length > 1 && <button className="hover:text-fg hover:underline" onClick={() => clearAiRemarks(root)}>Tout retirer</button>}</div>}
          <div className="overflow-hidden rounded border-l-4 border-acc bg-raise/50 px-2 py-1.5 text-[12px]" data-testid="suggestion">
            <button className="flex w-full items-center gap-1.5 text-left text-[11px] hover:text-acc" title="Voir dans le texte" onClick={() => void showSuggestion(root, s)}>
              {ai ? <span className="shrink-0 font-semibold">{KIND_NAMES[ai.kind]}</span> : mine ? <span className="font-semibold">Vous</span> : <span className="font-semibold" data-no-i18n>{s.author || s.login || "?"}</span>}
              <span className="shrink-0 text-dim" data-no-i18n>{!ai && s.date && timeAgo(s.date)}</span>
              <span className="ml-auto min-w-0 truncate font-mono text-dim" data-no-i18n>{s.file}{typeof at === "number" ? `:${at}` : ""}</span>
            </button>
            <div className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] [overflow-wrap:anywhere]" data-no-i18n>
              <div className={plain ? "" : "cm-ai-del"}>{s.before}</div>
              {plain ? null : s.after ? <div className="bg-ok/15">{s.after}</div> : <i className="text-dim">{t("(suppression du passage barré)")}</i>}
            </div>
            {s.note && <div className="mt-1 break-words" data-no-i18n>💬 {s.note}</div>}
            {lost && <div className="mt-1 text-[11px] text-warn">{at === "gone" ? "Ce fichier n'existe plus." : plain ? "Ce passage a changé depuis." : "Ce passage a changé depuis : à reprendre à la main si la correction sert encore."}</div>}
            {at === "done" && !plain && <div className="mt-1 text-[11px] text-ok">Cette correction est déjà dans le texte.</div>}
            <div className="mt-1.5 flex items-center gap-1">
              {!plain && !lost && at !== "done" && <Btn kind="primary" onClick={() => void decideSuggestion(root, s, true)}>✓ Accepter</Btn>}
              <Btn onClick={() => void decideSuggestion(root, s, false)}>{plain ? "✓ C'est vu" : mine || at === "done" ? "Retirer" : "✗ Refuser"}</Btn>
              {ai && <button className="ml-auto text-[10px] text-dim hover:text-fg hover:underline" data-report title="Réponse choquante ou dangereuse : prépare un mail pour l'auteur de Typhiv. Vous le relisez avant, rien ne part tout seul."
                onClick={() => void reportAiAnswer(`${s.note}${plain ? "" : `\n\n${s.after}`}`, ai.model)}>⚑ Signaler cette réponse</button>}
            </div>
          </div>
        </Fragment>);
      })}
    </section>
  );
}
