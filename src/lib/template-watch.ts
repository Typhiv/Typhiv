// "My templates" are displayed in several places (home page, "Manage" window, new project). As soon as a command
// changes them, wherever it comes from, the displayed lists are notified and read again: otherwise a deleted template stayed
// visible.
const CHANGES: ReadonlySet<string> = new Set(["template_save", "template_delete", "template_rename", "template_duplicate", "template_touch", "team_template_copy"]);
const listeners = new Set<() => void>();

export function onTemplatesChanged(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** Connected in src/api.ts: notifies after a successful command, and a failed one too (it may have stopped halfway). */
export function announceTemplates<T>(cmd: string, p: Promise<T>): Promise<T> {
  if (CHANGES.has(cmd)) void p.catch(() => {}).then(() => listeners.forEach((f) => f()));
  return p;
}
