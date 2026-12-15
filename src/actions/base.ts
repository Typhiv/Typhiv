// Outils communs : erreurs affichées, réglages, mode hors ligne.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errMsg } from "../api";
import { toast, useStore } from "../store";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Exécute une action et affiche l'erreur éventuelle sous forme de notification. */
export async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    toast("error", errMsg(e));
    return undefined;
  }
}

/** Vérifie qu'on est en ligne avant une action GitHub ; sinon explique calmement. */
export function requireOnline(silent = false): boolean {
  if (useStore.getState().online) return true;
  if (!silent) toast("info", "Vous êtes hors ligne : cette action a besoin d'internet. Votre travail reste enregistré sur l'ordinateur.");
  return false;
}

export async function saveSettingsPatch(patch: Partial<ReturnType<typeof useStore.getState>["settings"]>) {
  const before = useStore.getState().settings.recent_projects;
  const settings = { ...useStore.getState().settings, ...patch };
  useStore.setState({ settings });
  // La liste des récents appartient au moteur (`save_settings` n'y touche pas) : on lui dit ce qui est parti ou a déménagé.
  const changes = patch.recent_projects ? recentChanges(before, patch.recent_projects) : [];
  if (changes.length) await guard(() => api.recentChange(changes));
  await guard(() => api.saveSettings(settings));
}

/** Différence entre deux listes de récents : dossiers retirés (null), ou remplacés au même endroit par une nouvelle adresse. */
export function recentChanges(before: string[], after: string[]): [string, string | null][] {
  return before.flatMap((old, i): [string, string | null][] => {
    if (after.includes(old)) return [];
    const now = after[i];
    return [[old, before.length === after.length && now !== undefined && !before.includes(now) ? now : null]];
  });
}

/** Retire des récents les projets dont le dossier a été supprimé (les projets d'un disque débranché restent). */
export async function refreshRecent() {
  const list = await api.recentList().catch(() => null);
  const s = useStore.getState().settings;
  if (list && list.join("\n") !== s.recent_projects.join("\n")) useStore.setState({ settings: { ...s, recent_projects: list } });
}

export const isLocalMode = () => useStore.getState().settings.prefs["localMode"] === true;
export const autoBackupOn = () => { const p = useStore.getState().settings.prefs["autoBackup"]; return p === undefined ? isLocalMode() : p === true; };

export async function setPref(key: string, value: unknown) {
  await saveSettingsPatch({ prefs: { ...useStore.getState().settings.prefs, [key]: value } });
  const p = useStore.getState().panel;
  if (key === "localMode" && value === true && (p === "git" || p === "share")) useStore.setState({ panel: "files" });
}

export async function openExternal(url: string) {
  await guard(() => openUrl(url));
}
