// « Mes modèles » s'affichent à plusieurs endroits (page d'accueil, fenêtre « Gérer », nouveau projet). Dès qu'une commande
// les change, d'où qu'elle vienne, les listes affichées sont prévenues et se relisent : sinon un modèle supprimé restait visible.
const CHANGES: ReadonlySet<string> = new Set(["template_save", "template_delete", "template_rename", "template_duplicate", "template_touch", "team_template_copy"]);
const listeners = new Set<() => void>();

export function onTemplatesChanged(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** Branché dans src/api.ts : prévient après une commande réussie, et aussi ratée (elle a pu s'arrêter en route). */
export function announceTemplates<T>(cmd: string, p: Promise<T>): Promise<T> {
  if (CHANGES.has(cmd)) void p.catch(() => {}).then(() => listeners.forEach((f) => f()));
  return p;
}
