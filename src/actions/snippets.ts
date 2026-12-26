// Snippets: those of the application and those of the project (.vscode/typst.code-snippets), import and export.
// (Part of src/actions.ts: components always import from "../actions".)
import { open as openDialog, save as saveDialog } from "../lib/dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, errMsg, type Snippet } from "../api";
import { editors } from "../lib/bridge";
import { chosenName } from "../lib/tree";
import { t } from "../i18n";
import { parseCodeSnippets, stringifyCodeSnippets } from "../lib/snippet-syntax";
import { focusedRoot, toast, useStore } from "../store";
import { refuseIfReadOnly } from "./access";
import { guard, saveSettingsPatch } from "./base";
import { refreshTree } from "./projects";

// ───────────────────────── snippets ─────────────────────────

const SNIPPET_FILE = ".vscode/typst.code-snippets";

/** All the snippets usable in this project: the project's come before the application's (same prefix). */
export function allSnippets(root?: string | null): Snippet[] {
  const st = useStore.getState();
  const proj = root ? st.projectSnippets[root] ?? [] : [];
  const taken = new Set(proj.map((s) => s.prefix).filter(Boolean));
  return [...proj, ...st.snippets.filter((s) => !s.prefix || !taken.has(s.prefix))];
}

export function findByPrefix(root: string, word: string): Snippet | undefined {
  return allSnippets(root).find((s) => s.prefix && s.prefix === word);
}

/** Returns `false` if saving failed (the error is displayed). */
export async function persistSnippets(list: Snippet[]): Promise<boolean> {
  useStore.setState({ snippets: list });
  return !!(await guard(async () => { await api.saveSnippets(list); return true; }));
}

function shortcutKey(root: string, name: string) {
  return `${root}::${name}`;
}

export async function loadProjectSnippets(root: string) {
  let list: Snippet[] = [];
  try {
    const shortcuts = (useStore.getState().settings.prefs["snippetShortcuts"] ?? {}) as Record<string, string>;
    list = parseCodeSnippets(await api.readText(root, SNIPPET_FILE)).map((v) => ({
      id: "p:" + v.name, name: v.name, category: "Projet", prefix: v.prefix, body: v.body, description: v.description,
      shortcut: shortcuts[shortcutKey(root, v.name)] ?? "", scope: "project" as const,
    }));
  } catch { /* no file: no project snippet */ }
  useStore.setState((s) => ({ projectSnippets: { ...s.projectSnippets, [root]: list } }));
}

/** Returns `false` if the project file could not be written (the error is displayed). */
export async function persistProjectSnippets(root: string, list: Snippet[]): Promise<boolean> {
  useStore.setState((s) => ({ projectSnippets: { ...s.projectSnippets, [root]: list } }));
  const prefs = { ...useStore.getState().settings.prefs };
  const shortcuts = { ...((prefs["snippetShortcuts"] ?? {}) as Record<string, string>) };
  for (const k of Object.keys(shortcuts)) if (k.startsWith(root + "::")) delete shortcuts[k];
  for (const s of list) if (s.shortcut) shortcuts[shortcutKey(root, s.name)] = s.shortcut;
  prefs["snippetShortcuts"] = shortcuts;
  await saveSettingsPatch({ prefs });
  if (!list.length) {
    // nothing left to store: an empty file is left rather than deleting it (it may be shared through Git)
    const exists = await api.readText(root, SNIPPET_FILE).then(() => true, () => false);
    if (!exists) return true;
  }
  const text = stringifyCodeSnippets(list.map((s) => ({ name: s.name, prefix: s.prefix, body: s.body, description: s.description ?? "" })));
  const ok = !!(await guard(async () => { await api.writeText(root, SNIPPET_FILE, text); return true; }));
  await refreshTree(root);
  return ok;
}

export async function moveSnippetScope(root: string, s: Snippet) {
  const toProject = s.scope !== "project";
  if (toProject) {
    const list = useStore.getState().projectSnippets[root] ?? [];
    if (list.some((x) => x.name === s.name)) return toast("error", `Le projet a déjà un snippet « ${s.name} ».`);
    // The original is only removed if the copy is really written: otherwise the snippet would disappear at the next
    // startup.
    if (!(await persistProjectSnippets(root, [...list, { ...s, id: "p:" + s.name, scope: "project", category: "Projet" }]))) {
      useStore.setState((st) => ({ projectSnippets: { ...st.projectSnippets, [root]: list } }));
      return;
    }
    await persistSnippets(useStore.getState().snippets.filter((x) => x.id !== s.id));
    toast("success", "Snippet déplacé dans le projet (.vscode/typst.code-snippets) : il suivra le projet sur GitHub.");
  } else {
    const g = useStore.getState().snippets;
    if (!(await persistSnippets([...g, { ...s, id: crypto.randomUUID(), scope: "global", category: "Perso" }]))) {
      useStore.setState({ snippets: g });
      return;
    }
    await persistProjectSnippets(root, (useStore.getState().projectSnippets[root] ?? []).filter((x) => x.id !== s.id));
    toast("success", "Snippet disponible dans tous tes projets.");
  }
}

export async function exportSnippets(scope: "global" | "project", root: string | null) {
  const list = scope === "project" && root ? useStore.getState().projectSnippets[root] ?? [] : useStore.getState().snippets;
  const dest = await saveDialog({ title: t("Exporter les snippets (format VS Code)"), defaultPath: "typst.code-snippets", filters: [{ name: "Snippets VS Code", extensions: ["code-snippets", "json"] }] });
  if (!dest) return;
  const text = stringifyCodeSnippets(list.map((s) => ({ name: s.name, prefix: s.prefix, body: s.body, description: s.description ?? "" })));
  // Windows answers "C:\\…": cut at the last separator, whichever it is (the engine refuses a name containing one).
  const name = chosenName(dest), dir = dest.slice(0, -name.length - 1);
  if (await guard(async () => { await api.writeExternalText(dir, name, text); return true; }) !== true) return;
  toast("success", `${list.length} snippet(s) exporté(s)`, { label: "Afficher", run: () => void revealItemInDir(dest) });
}

export async function importSnippets(scope: "global" | "project", root: string | null) {
  const f = await openDialog({ multiple: false, title: t("Importer des snippets (format VS Code)"), filters: [{ name: "Snippets", extensions: ["code-snippets", "json"] }] });
  if (typeof f !== "string") return;
  const text = await guard(() => api.readExternalText(f));
  if (text === undefined) return;
  let incoming;
  try { incoming = parseCodeSnippets(text); } catch (e) { return toast("error", `Fichier de snippets illisible : ${errMsg(e)}`); }
  if (!incoming.length) return toast("info", "Aucun snippet dans ce fichier.");
  if (scope === "project" && root) {
    const cur = useStore.getState().projectSnippets[root] ?? [];
    const names = new Set(cur.map((s) => s.name));
    const add = incoming.filter((v) => !names.has(v.name)).map((v) => ({ id: "p:" + v.name, name: v.name, category: "Projet", prefix: v.prefix, body: v.body, description: v.description, shortcut: "", scope: "project" as const }));
    await persistProjectSnippets(root, [...cur, ...add]);
    toast("success", `${add.length} snippet(s) importé(s) dans le projet${incoming.length > add.length ? ` (${incoming.length - add.length} déjà présent(s))` : ""}`);
  } else {
    const cur = useStore.getState().snippets;
    const names = new Set(cur.map((s) => s.name));
    const add = incoming.filter((v) => !names.has(v.name)).map((v) => ({ id: crypto.randomUUID(), name: v.name, category: "Importés", prefix: v.prefix, body: v.body, description: v.description, shortcut: "", scope: "global" as const }));
    await persistSnippets([...cur, ...add]);
    toast("success", `${add.length} snippet(s) importé(s)`);
  }
}

export function insertSnippet(s: Snippet) {
  const root = focusedRoot();
  if (refuseIfReadOnly(root)) return;
  const h = root ? editors[root] : undefined;
  if (!h) return toast("info", "Ouvrez un fichier .typ dans l'éditeur pour insérer un snippet.");
  h.insertSnippet(s.body);
}
