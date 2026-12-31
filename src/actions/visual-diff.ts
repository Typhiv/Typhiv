// "Compare in pictures": which versions, and opening the window. (Part of src/actions.ts.)
import { api, type VisualDiff } from "../api";
import { t } from "../i18n";
import { choices, type VersionChoice } from "../lib/visual-diff";
import { getProject, toast, useStore } from "../store";
import { compileTarget, overlayOf } from "./compile";

export async function versionChoices(root: string): Promise<VersionChoice[]> {
  const [log, backups] = await Promise.all([api.gitLog(root, 200).catch(() => []), api.backupList(root).catch(() => [])]);
  return choices(log, backups);
}

/** `old`: chosen version (`git:…`, `backup:…`); absent: the most recent one that differs from today, usually the last. */
export async function openVisualDiff(root: string, old?: string, now = "") {
  const key = old ?? (await versionChoices(root))[0]?.key;
  if (!key) return void toast("info", "Aucune ancienne version pour l'instant : enregistrez une version (panneau Git), ou attendez la première sauvegarde automatique.");
  useStore.setState({ modal: { type: "visual-diff", root, a: key, b: now } });
}

export function compareInPictures(root: string, a: string, b: string): Promise<VisualDiff> {
  const p = getProject(root), main = p && compileTarget(p);
  if (!p || !main) return Promise.reject(new Error(t("Ouvrez d'abord un document.")));
  return api.compareVersions({ root, main, overlay: overlayOf(p) }, a, b);
}
