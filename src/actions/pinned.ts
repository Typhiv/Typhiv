// Pinned folders and files (at the top of the home page): pin, unpin, reorder, open; pinned
// files follow the renamings and deletions made in Typhiv.
// (Part of src/actions.ts: components always import from "../actions".)
import { open as openDialog } from "../lib/dialog";
import { t } from "../i18n";
import { MAX_PINNED, MAX_PINNED_FILES, PINNED_FILES_PREF, PINNED_PREF, isPinned, movePinned, forgetPinnedFiles, pinnedFiles, pinnedFolders, renamePinnedFiles, samePath, toggleFilePinned, togglePinned, type PinnedFile } from "../lib/pinned";
import { getProject, toast, useStore } from "../store";
import { saveSettingsPatch, setPref } from "./base";
import { openFile } from "./files";
import { openProjectAt } from "./projects";

const current = () => pinnedFolders(useStore.getState().settings.prefs);

/** Pins or unpins a folder. Returns true if the list changed. */
export async function togglePinFolder(path: string): Promise<boolean> {
  const next = togglePinned(current(), path);
  if (!next) {
    toast("info", t("Vous avez déjà {n} dossiers épinglés : désépinglez-en un d'abord.", { n: MAX_PINNED }));
    return false;
  }
  await setPref(PINNED_PREF, next);
  return true;
}

/** Removes a folder from the list (the folder itself is not touched). */
export async function unpinFolder(path: string) {
  if (isPinned(current(), path)) await togglePinFolder(path);
}

/** Removes a project from the home page: from the pinned and recent ones (the folder is not touched). */
export async function forgetProject(path: string) {
  const { prefs, recent_projects } = useStore.getState().settings;
  await saveSettingsPatch({
    recent_projects: recent_projects.filter((x) => !samePath(x, path)),
    ...(isPinned(current(), path) ? { prefs: { ...prefs, [PINNED_PREF]: current().filter((x) => !samePath(x, path)) } } : {}),
  });
}

/** Moves a folder up (-1) or down (+1) in the list. */
export async function movePinnedFolder(path: string, delta: -1 | 1) {
  const list = current();
  const next = movePinned(list, path, delta);
  if (next !== list) await setPref(PINNED_PREF, next);
}

/** Chooses a folder on the computer and pins it, without opening it. */
export async function pinPickedFolder() {
  const dir = await openDialog({ directory: true, multiple: false, title: t("Dossier à épingler") });
  if (typeof dir !== "string") return;
  if (isPinned(current(), dir)) {
    toast("info", "Ce dossier est déjà épinglé.");
    return;
  }
  if (await togglePinFolder(dir)) toast("success", "Dossier épinglé : il est en tête de l'accueil.");
}

// ───────────── pinned files ─────────────

const currentFiles = () => pinnedFiles(useStore.getState().settings.prefs);

/** Pins or unpins a project's file. Returns true if the list changed. */
export async function togglePinFile(root: string, path: string): Promise<boolean> {
  const next = toggleFilePinned(currentFiles(), root, path);
  if (!next) {
    toast("info", t("Vous avez déjà {n} fichiers épinglés : désépinglez-en un d'abord.", { n: MAX_PINNED_FILES }));
    return false;
  }
  await setPref(PINNED_FILES_PREF, next);
  return true;
}

/** Opens a pinned file: its project first (if not already open), then the file. */
export async function openPinnedFile(f: PinnedFile, pane?: number) {
  await openProjectAt(f.root, getProject(f.root) ? undefined : pane);
  const p = getProject(f.root);
  if (!p) return; // project not found: the error message is already displayed
  if (!p.tree.some((e) => e.path === f.path && !e.is_dir)) {
    toast("error", t("« {f} » n'existe plus dans ce projet (renommé ou supprimé en dehors de Typhiv ?).", { f: f.path }), {
      label: "Désépingler", run: () => void togglePinFile(f.root, f.path),
    });
    return;
  }
  await openFile(f.root, f.path);
}

/** A file or folder was renamed or moved in Typhiv: pinned files follow. */
export async function followPinnedRename(root: string, from: string, to: string) {
  const list = currentFiles();
  const next = renamePinnedFiles(list, root, from, to);
  if (next !== list) await setPref(PINNED_FILES_PREF, next);
}

/** A file or folder was deleted in Typhiv: its pinned files disappear from the list. */
export async function forgetPinnedEntry(root: string, path: string) {
  const list = currentFiles();
  const next = forgetPinnedFiles(list, root, path);
  if (next !== list) await setPref(PINNED_FILES_PREF, next);
}
