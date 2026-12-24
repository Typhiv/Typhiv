// Page « Corbeille » (barre de gauche). Sur l'accueil : projets supprimés en entier, puis fichiers supprimés des projets récents et épinglés ; projet ouvert :
// seulement ceux de ce projet. Ils sont lus dans la corbeille de l'ordinateur. Les remettre à leur place, ou les effacer pour de bon.
import { useCallback, useEffect, useState } from "react";
import { closePages, loadTeams, purgeProject, purgeTeamTrash, purgeTrash, restoreProject, restoreSubteam, restoreTeamProject, restoreTrash, sweepTeamTrash } from "../actions";
import { api, errMsg, type Team, type Trashed } from "../api";
import { t } from "../i18n";
import { PINNED_PREF, pinnedFolders } from "../lib/pinned";
import { rootKey } from "../lib/readonly";
import { trashDaysLeft } from "../lib/team-trash";
import { useStore } from "../store";
import { Armed, Btn, timeAgo } from "./ui";

/** Dossiers regardés : projets récents, puis épinglés, sans doublon. */
export function trashRoots(recent: string[], prefs: Record<string, unknown>): string[] {
  const seen = new Set<string>();
  return [...recent, ...pinnedFolders(prefs)].filter((r) => { const k = rootKey(r); return !seen.has(k) && !!seen.add(k); });
}

export function TrashPage() {
  const recent = useStore((s) => s.settings.recent_projects);
  const pinned = useStore((s) => s.settings.prefs[PINNED_PREF]);
  const open = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  // Corbeille des équipes : sur l'accueil, pour leurs administrateurs seulement.
  const user = useStore((s) => s.user);
  const online = useStore((s) => s.online);
  const teams = useStore((s) => s.teams);
  const bins = open ? [] : (teams?.teams ?? []).filter((x) => x.owner && (x.trash?.length || x.trash_teams?.length));
  useEffect(() => { if (!open && user && online) void loadTeams(true).then(() => sweepTeamTrash(useStore.getState().teams?.teams ?? [])); }, [open, user, online]);
  const [groups, setGroups] = useState<{ root: string; items: Trashed[] }[] | null>(null);
  const [whole, setWhole] = useState<Trashed[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const roots = open ? [open] : trashRoots(recent, { [PINNED_PREF]: pinned });
    try {
      const [lists, projects] = await Promise.all([api.trashLists(roots), open ? [] : api.trashProjects(roots)]);
      setWhole(projects);
      setGroups(roots.map((root, i) => ({ root, items: lists[i] ?? [] })).filter((g) => g.items.length));
      setErr("");
    } catch (e) { setGroups([]); setWhole([]); setErr(errMsg(e)); }
  }, [recent, pinned, open]);
  // Relue aussi au retour dans Typhiv : la corbeille a pu être vidée depuis Windows.
  useEffect(() => {
    const look = () => void load();
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [load]);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try { await f(); await load(); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="trash-page">
      <header className="flex items-center gap-2 border-b border-line bg-pane px-4 py-2.5">
        <h1 className="text-[16px] font-semibold">Corbeille</h1>
        <Btn kind="ghost" title="Relire la corbeille" aria-label="Relire la corbeille" disabled={busy} onClick={() => void load()}>↻</Btn>
        <Btn kind="primary" className="ml-auto" onClick={closePages}>{open ? "← Retour au projet" : "← Accueil"}</Btn>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-6">
        <div className="mx-auto max-w-2xl space-y-4 text-[12px]">
          <p className="text-dim">{open
            ? "Les fichiers supprimés de ce projet, sur cet ordinateur. Un fichier supprimé par un collègue n'est pas ici : il se retrouve dans le panneau Versions."
            : "Les projets supprimés en entier, et les fichiers supprimés de vos projets récents et épinglés, sur cet ordinateur. Un fichier supprimé par un collègue n'est pas ici : il se retrouve dans le panneau Versions de son projet."}</p>
          {err && <p className="rounded border border-warn/60 px-2 py-1 text-warn">{err}</p>}
          {groups === null && <p className="text-dim">Lecture de la corbeille…</p>}
          {groups?.length === 0 && !whole.length && !bins.length && !err && <p className="text-dim">La corbeille est vide.</p>}
          {bins.map((x) => <TeamBin key={x.login} team={x} busy={busy || !online} run={run} />)}
          {whole.length > 0 && (
            <section className="rounded-lg border border-line bg-pane p-3" data-testid="trash-projects">
              <h2 className="mb-2 text-[13px] font-semibold">Projets supprimés</h2>
              <ul className="divide-y divide-line">
                {whole.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 py-1.5" data-trashed={x.rel}>
                    <span className="min-w-0 flex-1 break-words" title={x.rel} data-no-i18n><span className="font-medium">📁 {x.rel.split(/[\\/]/).filter(Boolean).pop()}</span> <span className="font-mono text-[11px] text-dim">{x.rel}</span></span>
                    {x.deleted > 0 && <span className="text-[11px] text-dim">{timeAgo(new Date(x.deleted * 1000).toISOString())}</span>}
                    <Btn disabled={busy} title="Remettre tout le dossier à sa place, et sur l'accueil" onClick={() => void run(() => restoreProject(x))}>↩ Remettre</Btn>
                    <Armed danger disabled={busy} label="Effacer" armedLabel="Effacer tout le projet pour toujours ?" onRun={() => run(() => purgeProject(x))} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {groups?.map(({ root, items }) => (
            <section key={root} className="rounded-lg border border-line bg-pane p-3" data-trash-project={root}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="min-w-0 flex-1 truncate" title={root} data-no-i18n><span className="text-[13px] font-semibold">{root.split(/[\\/]/).filter(Boolean).pop()}</span> <span className="font-mono text-[11px] text-dim">{root}</span></h2>
                {items.length > 1 && <Armed danger disabled={busy} label="Tout effacer" armedLabel={t("Effacer {n} éléments pour toujours ?", { n: String(items.length) })} onRun={() => run(() => purgeTrash(root, items.map((x) => x.id)))} />}
              </div>
              <ul className="divide-y divide-line">
                {items.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 py-1.5" data-trashed={x.rel}>
                    <span className="min-w-0 flex-1 break-words font-medium" data-no-i18n>{x.rel}</span>
                    {x.deleted > 0 && <span className="text-[11px] text-dim">{timeAgo(new Date(x.deleted * 1000).toISOString())}</span>}
                    <Btn disabled={busy} title="Remettre ce fichier à sa place" onClick={() => void run(() => restoreTrash(root, x))}>↩ Remettre</Btn>
                    <Armed danger disabled={busy} label="Effacer" armedLabel="Effacer pour toujours ?" onRun={() => run(() => purgeTrash(root, [x.id]))} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Projets et sous-équipes supprimés d'une équipe : seuls ses administrateurs voient cette liste. */
function TeamBin({ team, busy, run }: { team: Team; busy: boolean; run: (f: () => Promise<unknown>) => Promise<void> }) {
  const rows = [
    ...(team.trash ?? []).map((r) => ({ id: r.name, name: r.name, icon: "📄", kind: "projet", day: r.trashed ?? "", back: () => restoreTeamProject(r) })),
    ...(team.trash_teams ?? []).map((s) => ({ id: s.repo, name: s.name, icon: "👥", kind: "sous-équipe", day: s.trashed, back: () => restoreSubteam(team.login, s.repo, s.name) })),
  ].sort((a, b) => b.day.localeCompare(a.day));
  return (
    <section className="rounded-lg border border-line bg-pane p-3" data-testid="trash-team">
      <h2 className="text-[13px] font-semibold">{t("Équipe « {name} »", { name: team.login })}</h2>
      <p className="mb-2 text-dim">Vous voyez cette liste parce que vous êtes administrateur. Après 30 jours, ce qui s'y trouve est effacé de GitHub pour toujours.</p>
      <ul className="divide-y divide-line">
        {rows.map((x) => {
          const left = trashDaysLeft(x.day);
          return (
            <li key={x.id} className="flex flex-wrap items-center gap-2 py-1.5" data-trashed={x.id}>
              <span className="min-w-0 flex-1 break-words"><span className="font-medium" data-no-i18n>{x.icon} {x.name}</span> <span className="text-[11px] text-dim">{x.kind}</span></span>
              <span className={left <= 5 ? "text-[11px] text-warn" : "text-[11px] text-dim"}>{left > 1 ? t("encore {n} jours", { n: left }) : left === 1 ? "encore 1 jour" : "30 jours passés"}</span>
              <Btn disabled={busy} title="Remettre dans l'équipe, pour tout le monde" onClick={() => void run(x.back)}>↩ Remettre</Btn>
              <Armed danger disabled={busy} label="Effacer" armedLabel="Effacer de GitHub pour toujours ?" onRun={() => run(() => purgeTeamTrash(team.login, x.id))} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
