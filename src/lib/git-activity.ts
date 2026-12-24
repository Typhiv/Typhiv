// Opérations qui peuvent durer (réseau, gros projet) : une petite fenêtre « Git travaille… » (ou « Typhiv travaille… »
// pour l'export, les modèles, les archives) les montre, pour qu'on ne croie pas que l'application est bloquée. Branché dans `src/api.ts` : chaque commande ci-dessous
// est suivie automatiquement, d'où qu'elle vienne (bouton, synchronisation automatique, fermeture d'un projet…).
import { useSyncExternalStore } from "react";

/** Commandes suivies et phrase affichée pendant qu'elles tournent. */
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

/** Autres opérations longues (pas Git) : la fenêtre s'intitule alors « Typhiv travaille… ». */
export const WORK_LABELS: Record<string, string> = {
  export_pdf: "Export du document en PDF…",
  export_pages: "Export du document…",
  export_web: "Export du document…",
  template_create: "Création du projet à partir du modèle (téléchargement si besoin)…",
  universe_refresh: "Téléchargement du catalogue des modèles officiels…",
  zip_export: "Création de l'archive zip…",
  export_clean_zip: "Création de l'archive zip…",
  zip_import: "Import de l'archive zip…",
  reduce_images: "Allègement des images…",
  backup_restore: "Restauration de la sauvegarde…",
};

/** Une opération courte (la plupart) ne montre rien : la fenêtre n'apparaît qu'après ce délai. */
export const SHOW_AFTER_MS = 800;
/** Au-delà, on rassure : la connexion est peut-être lente, mais rien n'est perdu. */
export const SLOW_MS = 10_000;

export interface GitJob { id: number; label: string; since: number; git: boolean }

let jobs: GitJob[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Suit la commande `cmd` si elle fait partie des opérations longues ; sinon la lance telle quelle. */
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

/** Opérations à montrer à l'instant `now` : celles qui tournent depuis plus de `SHOW_AFTER_MS`, sans doublon de phrase. */
export function visibleGitJobs(list: GitJob[], now: number): { label: string; seconds: number; git: boolean }[] {
  const out = new Map<string, { seconds: number; git: boolean }>();
  for (const j of list) {
    if (now - j.since < SHOW_AFTER_MS) continue;
    const s = Math.floor((now - j.since) / 1000);
    out.set(j.label, { seconds: Math.max(out.get(j.label)?.seconds ?? 0, s), git: j.git });
  }
  return [...out].map(([label, v]) => ({ label, ...v }));
}

/** Titre de la fenêtre : « Git travaille… » si tout ce qui tourne est du Git, sinon « Typhiv travaille… ». */
export const activityTitle = (shown: { git: boolean }[]) => (shown.every((j) => j.git) ? "Git travaille…" : "Typhiv travaille…");

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useGitJobs = () => useSyncExternalStore(subscribe, gitJobs, gitJobs);
