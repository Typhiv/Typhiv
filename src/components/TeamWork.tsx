// Travailler à plusieurs dans un projet : fenêtre d'avancement des chapitres, relecture demandée à un collègue, et fichiers
// communs de l'équipe (carte de la page « Équipes », fenêtre du projet).
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addTeamCommons, askReview, directoryOf, followChapters, loadCommons, loadPeople, loadProgress, loadTeamCommons, loadTeams, needsUpdate, notSentYet, releaseCommon, removeTeamCommon,
  setProgress, templatesKey, updateCommons, useCommon as addCommon,
} from "../actions";
import type { CommonFile, LinkedCommon, ProgressState, ProgressStep } from "../api";
import { t } from "../i18n";
import { subLabel } from "../lib/discussions";
import { personName } from "../lib/people";
import { chapters, PROGRESS_COLORS, PROGRESS_NAMES, PROGRESS_STATES, progressCount } from "../lib/progress";
import { sameLogin, teamProject, todayIso } from "../lib/team";
import { canEnter } from "../lib/team-tree";
import { useStore } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { useTemplateManager } from "./TeamTemplates";
import { Btn, Field, cx } from "./ui";

const NO_STEPS: ProgressStep[] = [];
const NO_LINKS: LinkedCommon[] = [];

// ───────────── avancement ─────────────

export const progressText = (c: { done: number; total: number }) => (c.done === c.total ? t("✓ tout est fini ({n})", { n: c.total }) : t("{done} sur {total} finis", { done: c.done, total: c.total }));

export function ProgressBar({ count, className }: { count: { done: number; total: number }; className?: string }) {
  return (
    <span className={cx("block h-1.5 overflow-hidden rounded-full bg-line", className)} role="progressbar" aria-valuemin={0} aria-valuemax={count.total} aria-valuenow={count.done} aria-label={progressText(count)} title={progressText(count)}>
      <span className="block h-full rounded-full bg-ok" style={{ width: `${(100 * count.done) / Math.max(1, count.total)}%` }} />
    </span>
  );
}

/** Pastille de couleur d'un chapitre, dans la liste des fichiers. */
export function StepDot({ step, onClick }: { step: ProgressStep; onClick: () => void }) {
  const prefs = useStore((s) => s.settings.prefs);
  const label = t(PROGRESS_NAMES[step.state]) + (step.who ? ` · ${personName(prefs, step.who, null, step.who)}` : "");
  return <button data-testid="step-dot" title={label} aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }} className="grid h-5 w-4 shrink-0 place-items-center"><span className="size-2.5 rounded-full" style={{ background: PROGRESS_COLORS[step.state] }} /></button>;
}

/** En tête de la liste des fichiers : la barre, si le projet suit son avancement. */
export function ProgressHead({ root }: { root: string }) {
  const steps = useStore((s) => s.progress[root]) ?? NO_STEPS;
  if (!steps.length) return null;
  const count = progressCount(steps);
  return (
    <button data-testid="progress-head" title="Voir et changer l'avancement des chapitres" className="mx-3 mb-2 block w-[calc(100%-1.5rem)] text-left text-[11px] text-dim hover:text-fg" onClick={() => useStore.setState({ modal: { type: "progress", root } })}>
      <span data-no-i18n>{progressText(count)}</span>
      <ProgressBar count={count} className="mt-1" />
    </button>
  );
}

export function ProgressModal({ root, file }: { root: string; file?: string }) {
  const tree = useStore((s) => s.projects[root]?.tree);
  const main = useStore((s) => s.projects[root]?.main);
  const steps = useStore((s) => s.progress[root]) ?? NO_STEPS;
  const readOnly = useStore((s) => !!s.readOnly[root]);
  const teams = useStore((s) => s.teams);
  const people = useStore((s) => s.teamPeople);
  const prefs = useStore((s) => s.settings.prefs);
  const inTeam = teamProject(teams?.teams, root);
  const [busy, setBusy] = useState(false);
  const focused = useRef<HTMLDivElement>(null);
  useEffect(() => { void loadProgress(root); }, [root]);
  const org = inTeam?.team.login;
  useEffect(() => { if (org) void loadPeople(org); }, [org]);
  useEffect(() => focused.current?.scrollIntoView({ block: "center" }), []);
  const files = useMemo(() => chapters(tree ?? []), [tree]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const known = useMemo(() => directoryOf(root).people.map((p) => ({ id: p.login ?? p.label, label: p.label, me: p.me })), [root, people, teams, prefs]);
  const byPath = new Map(steps.map((s) => [s.path, s]));
  const count = progressCount(steps);
  const change = (path: string, state: ProgressState | null, who: string) => { setBusy(true); void setProgress(root, path, state, who).finally(() => setBusy(false)); };
  const rest = files.filter((f) => f !== main && !byPath.has(f));
  return (
    <Dialog title="Avancement des chapitres" wide>
      {steps.length > 0
        ? <div className="mb-3"><div className="mb-1 text-[12px]" data-no-i18n>{progressText(count)}</div><ProgressBar count={count} /></div>
        : <p className="mb-3 text-[12px] text-dim">Choisissez l'état de chaque chapitre et, si vous voulez, son responsable. La couverture du projet montrera une petite barre. Vos collègues le voient avec la prochaine version que vous envoyez.</p>}
      {!files.length && <p className="text-[12px] text-dim">Ce projet n'a pas encore de fichier Typst.</p>}
      <div className="space-y-0.5" data-testid="progress-list">
        {files.map((f) => {
          const step = byPath.get(f);
          const who = step?.who ?? "";
          const listed = known.some((p) => sameLogin(p.id, who));
          return (
            <div key={f} ref={f === file ? focused : undefined} className={cx("flex items-center gap-2 rounded px-2 py-1", f === file ? "bg-acc/10" : "hover:bg-raise")}>
              <span className="size-2.5 shrink-0 rounded-full border border-line" style={step ? { background: PROGRESS_COLORS[step.state], borderColor: "transparent" } : undefined} aria-hidden />
              <span className={cx("min-w-0 flex-1 truncate text-[13px]", !step && "text-dim")} title={f} data-no-i18n>{f}</span>
              <select value={step?.state ?? ""} disabled={readOnly || busy} aria-label={t("État de « {file} »", { file: f })} className="w-[110px] px-1 py-1 text-[12px]" onChange={(e) => change(f, (e.target.value || null) as ProgressState | null, who)}>
                <option value="">Pas suivi</option>
                {PROGRESS_STATES.map((s) => <option key={s} value={s}>{PROGRESS_NAMES[s]}</option>)}
              </select>
              <select value={listed ? known.find((p) => sameLogin(p.id, who))!.id : who} disabled={readOnly || busy || !step} aria-label={t("Responsable de « {file} »", { file: f })} className="w-[150px] px-1 py-1 text-[12px]" onChange={(e) => step && change(f, step.state, e.target.value)}>
                <option value="">Personne</option>
                {who && !listed && <option value={who} data-no-i18n>{who}</option>}
                {known.map((p) => <option key={p.id} value={p.id} data-no-i18n>{p.me ? t("{name} (vous)", { name: p.label }) : p.label}</option>)}
              </select>
              {inTeam && !readOnly && <button title="Demander à un collègue de relire ce chapitre" aria-label={t("Demander une relecture de « {file} »", { file: f })} className="rounded px-1.5 py-0.5 text-[13px] hover:bg-line" onClick={() => useStore.setState({ modal: { type: "ask-review", root, file: f } })}>🔎</button>}
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex items-center gap-2">
        {!readOnly && rest.length > 1 && <Btn disabled={busy} onClick={() => { setBusy(true); void followChapters(root, rest).finally(() => setBusy(false)); }}>{steps.length ? "Suivre aussi les autres" : "Suivre tous les chapitres"}</Btn>}
        <Btn kind="primary" className="ml-auto" onClick={closeModal}>Fermer</Btn>
      </div>
    </Dialog>
  );
}

// ───────────── demander une relecture ─────────────

export function AskReviewModal({ root, file: first }: { root: string; file: string | null }) {
  const teams = useStore((s) => s.teams);
  const user = useStore((s) => s.user);
  const people = useStore((s) => s.teamPeople);
  const prefs = useStore((s) => s.settings.prefs);
  const online = useStore((s) => s.online);
  const tree = useStore((s) => s.projects[root]?.tree);
  const inTeam = teamProject(teams?.teams, root);
  const org = inTeam?.team.login;
  const [file, setFile] = useState(first ?? "");
  const [login, setLogin] = useState("");
  const [note, setNote] = useState("");
  const [due, setDue] = useState("");
  const [waiting] = useState(() => notSentYet(root));
  const [send, setSend] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (user && !teams) void loadTeams(false); }, [user, teams]);
  useEffect(() => { if (org) void loadPeople(org); }, [org]);
  if (!inTeam || !org) {
    return (
      <Dialog title="Demander une relecture">
        <p className="text-[12px]">{!user ? "Connectez-vous d'abord à GitHub : c'est ainsi que votre collègue reçoit la demande." : "Ce projet n'est pas dans une équipe. La demande passe par l'équipe : mettez d'abord le projet dans une équipe (panneau Partage), puis revenez ici."}</p>
        <div className="mt-4 text-right"><Btn kind="primary" onClick={closeModal}>Fermer</Btn></div>
      </Dialog>
    );
  }
  const others = (people[org.toLowerCase()]?.everyone ?? []).filter((p) => !sameLogin(p.login, user?.login));
  const files = chapters(tree ?? []);
  const go = () => {
    setBusy(true);
    void askReview(root, { file: file || null, login, note, due: due || null, send: waiting && send && online })
      .then((ok) => { if (ok && useStore.getState().modal?.type === "ask-review") closeModal(); }).finally(() => setBusy(false));
  };
  return (
    <Dialog title="Demander une relecture">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (login && !busy) go(); }}>
        <Field label="À qui">
          <select autoFocus value={login} onChange={(e) => setLogin(e.target.value)} className="w-full px-2 py-1.5">
            <option value="">Choisir…</option>
            {others.map((p) => <option key={p.login} value={p.login} data-no-i18n>{personName(prefs, `@${p.login}`, null, p.login)}</option>)}
          </select>
        </Field>
        {!others.length && <p className="text-[11px] text-warn">{online ? "Aucun autre membre trouvé dans cette équipe." : "Hors ligne : la liste des membres n'a pas encore été lue sur cet ordinateur."}</p>}
        <Field label="Quoi">
          <select value={file} onChange={(e) => setFile(e.target.value)} className="w-full px-2 py-1.5">
            <option value="">Tout le document</option>
            {files.map((f) => <option key={f} value={f} data-no-i18n>{f}</option>)}
          </select>
        </Field>
        <Field label="Message (facultatif)"><input value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} placeholder={t("ex. : surtout la conclusion")} className="w-full px-2 py-1.5" /></Field>
        <Field label="Pour le (facultatif)"><input type="date" min={todayIso()} value={due} onChange={(e) => setDue(e.target.value)} className="block px-2 py-1.5" /></Field>
        {waiting && (online
          ? <label className="flex items-start gap-2 text-[12px]"><input type="checkbox" className="mt-0.5" checked={send} onChange={(e) => setSend(e.target.checked)} /><span>Envoyer d'abord mes dernières modifications (sinon votre collègue lira l'ancienne version)</span></label>
          : <p className="text-[11px] text-warn">Hors ligne : la demande partira au retour d'internet. Pensez à envoyer aussi vos dernières modifications.</p>)}
        <p className="text-[11px] text-dim">Votre collègue voit la demande dans sa cloche, ouvre le texte et propose ses corrections. Vous les acceptez ou les refusez dans le panneau Commentaires.</p>
        <div className="flex justify-end gap-2">
          <Btn type="button" kind="ghost" onClick={closeModal}>Annuler</Btn>
          <Btn type="submit" kind="primary" disabled={!login || busy}>{busy ? "Envoi…" : "Demander"}</Btn>
        </div>
      </form>
    </Dialog>
  );
}

// ───────────── fichiers communs ─────────────

const size = (n: number) => (n >= 1_000_000 ? t("{n} Mo", { n: (n / 1_000_000).toFixed(1) }) : t("{n} Ko", { n: Math.max(1, Math.round(n / 1000)) }));

/** Carte « Fichiers communs » de la page « Équipes ». */
export function TeamCommons({ org, sub, owner }: { org: string; sub: string | null; owner: boolean }) {
  const list = useStore((s) => s.teamCommons[templatesKey(org, sub)]);
  const online = useStore((s) => s.online);
  const manager = useTemplateManager(org, sub, owner);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadTeamCommons(org, sub).then((e) => { if (alive) setError(e); });
    return () => { alive = false; };
  }, [org, sub, online]);
  const run = (f: () => Promise<void>) => { setBusy(true); void f().finally(() => setBusy(false)); };
  return (
    <div data-testid="team-commons">
      <div className="mb-1 flex items-center gap-2 text-[12px] font-medium">
        <span>{sub ? "🗂 Fichiers communs de la sous-équipe" : "🗂 Fichiers communs de l'équipe"}</span>
        {manager && <button className="ml-auto text-[11px] font-normal text-dim hover:text-fg disabled:opacity-40" disabled={!online || busy} title={online ? "Un fichier du même nom est remplacé" : "Il faut internet pour ajouter un fichier commun"} onClick={() => run(() => addTeamCommons(org, sub))}>{busy ? "Envoi…" : "+ Ajouter des fichiers"}</button>}
      </div>
      {error && <p className="mb-1 text-[11px] text-warn" data-no-i18n>{t("Fichiers communs pas relus sur GitHub : {error}", { error })}</p>}
      {!list ? <p className="text-[12px] text-dim">Lecture…</p> : !list.length ? (
        <p className="text-[12px] text-dim">{manager
          ? "Aucun fichier commun. Ajoutez le logo, la bibliographie ou les couleurs de l'équipe : chacun les met dans ses projets en un clic, et une nouvelle version est proposée partout."
          : sub ? "Aucun fichier commun. Un administrateur de l'équipe ou un responsable de la sous-équipe peut en ajouter." : "Aucun fichier commun. Un administrateur de l'équipe peut en ajouter."}</p>
      ) : (
        <>
          {list.map((f) => (
            <div key={f.name} className="group flex items-center gap-2 rounded px-1 py-1 text-[12px] hover:bg-raise">
              <span className="min-w-0 flex-1 truncate" title={f.name} data-no-i18n>{f.name}</span>
              <span className="text-[10px] text-dim" data-no-i18n>{size(f.size)}</span>
              {manager && <button className="px-1 text-dim opacity-0 hover:text-bad focus:opacity-100 group-hover:opacity-100 disabled:opacity-30" disabled={!online || busy} title="Retirer des fichiers communs" aria-label={t("Retirer « {name} » des fichiers communs", { name: f.name })} onClick={() => run(() => removeTeamCommon(org, sub, f.name))}>✕</button>}
            </div>
          ))}
          <p className="mt-1 text-[11px] text-dim">Pour en mettre un dans un projet : ouvrez le projet, menu « Dossier », « Fichiers communs de l'équipe… ».</p>
        </>
      )}
    </div>
  );
}

const STATE_TEXT: Record<LinkedCommon["state"], string> = {
  same: "à jour", outdated: "nouvelle version", clash: "nouvelle version, et vous l'avez retouché ici", edited: "retouché dans ce projet", gone: "retiré par l'équipe : votre copie reste", unknown: "original pas lu sur cet ordinateur",
};

/** Fenêtre d'un projet : ce qu'il utilise déjà, puis ce que l'équipe propose. */
export function CommonsModal({ root }: { root: string }) {
  const teams = useStore((s) => s.teams);
  const user = useStore((s) => s.user);
  const links = useStore((s) => s.commons[root]) ?? NO_LINKS;
  const known = useStore((s) => s.teamCommons);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inTeam = teamProject(teams?.teams, root);
  // Projet d'une équipe : ses espaces. Projet personnel : toutes ses équipes (un logo peut servir partout).
  const spaces = useMemo(() => (inTeam ? [inTeam.team] : teams?.teams ?? []).flatMap((tm) => [
    { org: tm.login, sub: null as string | null, label: tm.login },
    ...tm.subteams.filter((s) => canEnter(s) && (!inTeam || inTeam.subs.includes(s))).map((s) => ({ org: tm.login, sub: s.slug as string | null, label: `${tm.login} › ${subLabel(s)}` })),
  ]), [teams, root]); // eslint-disable-line react-hooks/exhaustive-deps
  const wanted = spaces.map((s) => templatesKey(s.org, s.sub)).join("\n");
  useEffect(() => { if (user && !teams) void loadTeams(false); }, [user, teams]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      for (const s of spaces) { const e = await loadTeamCommons(s.org, s.sub); if (e && alive) setError(e); }
      if (alive) await loadCommons(root, false);
    })();
    return () => { alive = false; };
  }, [root, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = (f: () => Promise<unknown>) => { setBusy(true); void f().finally(() => { setBusy(false); }); };
  const old = links.filter(needsUpdate);
  const has = (org: string, sub: string | null, f: CommonFile) => links.some((l) => sameLogin(l.org, org) && (l.sub ?? null) === sub && l.name === f.name);
  const offers = spaces.map((s) => ({ ...s, files: known[templatesKey(s.org, s.sub)] ?? [] })).filter((s) => s.files.length);
  return (
    <Dialog title="Fichiers communs de l'équipe" wide>
      {!user && !links.length && <p className="text-[12px]">Connectez-vous à GitHub pour voir les fichiers communs de vos équipes.</p>}
      {error && <p className="mb-2 text-[11px] text-warn" data-no-i18n>{t("Fichiers communs pas relus sur GitHub : {error}", { error })}</p>}
      {links.length > 0 && (
        <section className="mb-4" data-testid="commons-here">
          <div className="mb-1 flex items-center gap-2 text-[12px] font-medium"><span>Dans ce projet</span>
            {old.length > 1 && <Btn kind="primary" className="ml-auto" disabled={busy} onClick={() => run(() => updateCommons(root, old))}>Tout mettre à jour</Btn>}</div>
          {links.map((l) => (
            <div key={l.path} className="flex items-center gap-2 rounded px-1 py-1 text-[12px] hover:bg-raise">
              <span className="min-w-0 truncate font-mono text-[12px]" data-no-i18n>{l.path}</span>
              <span className={cx("min-w-0 flex-1 text-[11px]", needsUpdate(l) ? "text-warn" : "text-dim")}>{STATE_TEXT[l.state]}</span>
              {needsUpdate(l) && <Btn disabled={busy} onClick={() => run(() => updateCommons(root, [l]))}>Mettre à jour</Btn>}
              <button className="shrink-0 text-[11px] text-dim hover:text-fg disabled:opacity-40" disabled={busy} title="Le fichier reste dans le projet, mais Typhiv ne proposera plus les nouvelles versions" onClick={() => run(() => releaseCommon(root, l.path))}>Ne plus suivre</button>
            </div>
          ))}
        </section>
      )}
      {offers.map((s) => (
        <section key={`${s.org}/${s.sub}`} className="mb-3">
          <div className="mb-1 text-[12px] font-medium" data-no-i18n>{s.label}</div>
          {s.files.map((f) => (
            <div key={f.name} className="flex items-center gap-2 rounded px-1 py-1 text-[12px] hover:bg-raise">
              <span className="min-w-0 flex-1 truncate" data-no-i18n>{f.name}</span>
              <span className="text-[10px] text-dim" data-no-i18n>{size(f.size)}</span>
              {has(s.org, s.sub, f) ? <span className="text-[11px] text-ok">✓ dans le projet</span> : <Btn disabled={busy} onClick={() => run(() => addCommon(root, s.org, s.sub, f.name))}>Ajouter au projet</Btn>}
            </div>
          ))}
        </section>
      ))}
      {user && !offers.length && <p className="text-[12px] text-dim">Vos équipes n'ont pas encore de fichier commun. Un administrateur en ajoute depuis la page « Équipes ».</p>}
      <p className="mt-2 text-[11px] text-dim">Une vraie copie est mise dans le dossier « communs » du projet : il compile donc aussi hors ligne et chez quelqu'un qui n'est pas dans l'équipe.</p>
      <div className="mt-4 text-right"><Btn kind="primary" onClick={closeModal}>Fermer</Btn></div>
    </Dialog>
  );
}
