// Page « Corbeille » (barre de gauche). Sur l'accueil : projets supprimés en entier, puis fichiers supprimés des projets récents et épinglés ; projet ouvert :
// seulement ceux de ce projet. Ils sont lus dans la corbeille de l'ordinateur. Les remettre à leur place, ou les effacer pour de bon.
import { useCallback, useEffect, useState } from "react";
import { closePages, purgeProject, purgeTrash, restoreProject, restoreTrash } from "../actions";
import { api, errMsg, type Trashed } from "../api";
import { t } from "../i18n";
import { PINNED_PREF, pinnedFolders } from "../lib/pinned";
import { rootKey } from "../lib/readonly";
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
          {groups?.length === 0 && !whole.length && !err && <p className="text-dim">La corbeille est vide.</p>}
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
