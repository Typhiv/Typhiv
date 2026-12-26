// Shared tools: displayed errors, settings, offline mode.
// (Part of src/actions.ts: components always import from "../actions".)
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errMsg } from "../api";
import { toast, useStore } from "../store";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs an action and displays any error as a notification. */
export async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    toast("error", errMsg(e));
    return undefined;
  }
}

/** Checks that we are online before a GitHub action; otherwise explains calmly. */
export function requireOnline(silent = false): boolean {
  if (useStore.getState().online) return true;
  if (!silent) toast("info", "Vous êtes hors ligne : cette action a besoin d'internet. Votre travail reste enregistré sur l'ordinateur.");
  return false;
}

export async function saveSettingsPatch(patch: Partial<ReturnType<typeof useStore.getState>["settings"]>) {
  const before = useStore.getState().settings.recent_projects;
  const settings = { ...useStore.getState().settings, ...patch };
  useStore.setState({ settings });
  // The recent list belongs to the engine (`save_settings` does not touch it): we tell it what left or moved.
  const changes = patch.recent_projects ? recentChanges(before, patch.recent_projects) : [];
  if (changes.length) await guard(() => api.recentChange(changes));
  await guard(() => api.saveSettings(settings));
}

/** Difference between two recent lists: folders removed (null), or replaced at the same place by a new address. */
export function recentChanges(before: string[], after: string[]): [string, string | null][] {
  return before.flatMap((old, i): [string, string | null][] => {
    if (after.includes(old)) return [];
    const now = after[i];
    return [[old, before.length === after.length && now !== undefined && !before.includes(now) ? now : null]];
  });
}

/** Removes from the recent list the projects whose folder was deleted (projects on an unplugged disk stay). */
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
