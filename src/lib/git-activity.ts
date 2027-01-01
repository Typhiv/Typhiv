// Operations that may take time (network, large project): a small "Git is working…" window (or "Typhiv is working…"
// for export, templates, archives) shows them, so that nobody thinks the application is stuck. Connected in `src/api.ts`: each command below
// is tracked automatically, wherever it comes from (button, automatic synchronisation, closing a project…).
import { useSyncExternalStore } from "react";

/** Tracked commands and sentence displayed while they run. */
export const GIT_LABELS: Record<string, string> = {
  github_clone: "Téléchargement du projet depuis GitHub…",
  team_clone: "Téléchargement du projet depuis GitHub…",
  git_fetch: "Récupération des changements depuis GitHub…",
  git_pull: "Récupération des changements depuis GitHub…",
  git_push: "Envoi de vos changements sur GitHub…",
  github_publish: "Publication du projet sur GitHub…",
  git_share_tag: "Envoi de l'étiquette sur GitHub…",
  claims_set: "Envoi de la réservation sur GitHub…",
  git_commit: "Enregistrement d'une version…",
  git_restore_version: "Retour à une ancienne version…",
  git_repair_push: "Réparation de l'envoi…",
  git_maintenance: "Rangement de l'historique Git…",
};

/** Other long operations (not Git): the window is then titled "Typhiv is working…". */
export const WORK_LABELS: Record<string, string> = {
  export_pdf: "Export du document en PDF…",
  export_pages: "Export du document…",
  export_web: "Export du document…",
  convert_export: "Export du document…",
  convert_import: "Conversion du document…",
  table_read: "Lecture du tableau…",
  table_grid: "Lecture du tableau…",
  compare_versions: "Comparaison des deux versions, page par page…",
  template_create: "Création du projet à partir du modèle (téléchargement si besoin)…",
  universe_refresh: "Téléchargement du catalogue des modèles officiels…",
  zip_export: "Création de l'archive zip…",
  export_clean_zip: "Création de l'archive zip…",
  zip_import: "Import de l'archive zip…",
  reduce_images: "Allègement des images…",
  backup_restore: "Restauration de la sauvegarde…",
};

/** A short operation (most of them) shows nothing: the window only appears after this delay. */
export const SHOW_AFTER_MS = 800;
/** Beyond this, we reassure: the connection may be slow, but nothing is lost. */
export const SLOW_MS = 10_000;

export interface GitJob { id: number; label: string; since: number; git: boolean }

let jobs: GitJob[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Tracks the command `cmd` if it is one of the long operations; otherwise runs it as is. */
export function trackGit<T>(cmd: string, run: () => Promise<T>): Promise<T> {
  const git = cmd in GIT_LABELS;
  const label = GIT_LABELS[cmd] ?? WORK_LABELS[cmd];
  if (!label) return run();
  const job: GitJob = { id: nextId++, label, since: Date.now(), git };
  jobs = [...jobs, job];
  emit();
  const done = () => { jobs = jobs.filter((j) => j.id !== job.id); emit(); };
  let p: Promise<T>;
  try { p = run(); } catch (e) { done(); return Promise.reject(e); }
  return p.finally(done);
}

export const gitJobs = () => jobs;

/** Operations to show at time `now`: those running for more than `SHOW_AFTER_MS`, without duplicate sentences. */
export function visibleGitJobs(list: GitJob[], now: number): { label: string; seconds: number; git: boolean }[] {
  const out = new Map<string, { seconds: number; git: boolean }>();
  for (const j of list) {
    if (now - j.since < SHOW_AFTER_MS) continue;
    const s = Math.floor((now - j.since) / 1000);
    out.set(j.label, { seconds: Math.max(out.get(j.label)?.seconds ?? 0, s), git: j.git });
  }
  return [...out].map(([label, v]) => ({ label, ...v }));
}

/** Title of the window: "Git is working…" if everything running is Git, otherwise "Typhiv is working…". */
export const activityTitle = (shown: { git: boolean }[]) => (shown.every((j) => j.git) ? "Git travaille…" : "Typhiv travaille…");

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useGitJobs = () => useSyncExternalStore(subscribe, gitJobs, gitJobs);
