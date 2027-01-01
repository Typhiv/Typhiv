// Application startup and closing, theme, language, updates, reporting a problem.
// (Part of src/actions.ts: components always import from "../actions".)
import { watchLayerOps } from "./annotations";
import { watchNotes } from "./notes";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { api, errMsg } from "../api";
import { saveSession } from "../lib/session";
import { detectLang, setLang, startI18n, t, type UiLang } from "../i18n";
import { startNotifications } from "../notifications";
import { warmSpelling } from "../spell-actions";
import { askChoice, dismissToast, getProject, setToastText, toast, useStore } from "../store";
import { startersIn } from "../lib/starter-snippets";
import { watchAccess } from "./access";
import { requireOnline, guard, openExternal, saveSettingsPatch, setPref } from "./base";
import { leaveProjectDetailed, openProjectAt, watchTrees } from "./projects";
import { importDropped, openFile, saveAll } from "./files";
import { importDocument } from "./convert";
import { isImportable } from "../lib/convert";
import { basename } from "../lib/tree";
import { save } from "../lib/dialog";
import { GUIDES, type GuideLang } from "../lib/guide";
import { autoSyncTick, simpleTick, simpleMode, syncNow, backupTick, autoVersionTick } from "./auto";
import { verifyGithub } from "./github";
import { sendOutbox } from "./team";
import { closeSecondWindows, watchSecondWindows } from "./windows";
import { compareVersions, newsToShow, NEWS, SEEN_PREF } from "../lib/whats-new";

// ───────────────────────── closing, log, offline ─────────────────────────

/** The window closes for good (after the questions). */
let closing = false;
/** The closing questions are displayed: a 2nd click on ✕ does not close without an answer. */
let asking = false;
/** A Typhiv update is being downloaded (see installAppUpdate). */
let installing = false;

/**
 * Closing the application: everything is saved to disk, then we say where the work stands. If some changes
 * are not on GitHub yet (or in no version), or if a file could not be saved, we ask;
 * otherwise the window closes at once, without a question.
 */
export async function quitSafely() {
  if (closing || asking) return;
  asking = true;
  try {
    // Update being downloaded: closing cancels it without damaging anything (it is only installed once
    // fully downloaded and its signature checked); we warn anyway, so as not to lose it by accident.
    if (installing) {
      const go = await askChoice({
        title: "Mise à jour en cours",
        message: "Typhiv télécharge sa mise à jour. Si vous fermez maintenant, elle est simplement annulée : rien n'est abîmé, et elle vous sera reproposée au prochain démarrage.",
        options: [
          { id: "wait", label: "Attendre la fin", kind: "primary" },
          { id: "quit", label: "Fermer quand même" },
        ],
      });
      if (go !== "quit") return;
    }
    const panes = [...new Set(useStore.getState().panes)];
    // Everything is saved and nothing is waiting to be sent: the window closes without a question.
    for (const root of panes) {
      if ((await leaveProjectDetailed(root, false)) === "stay") return;
    }
    closing = true;
  } finally {
    asking = false;
  }
  await closeSecondWindows();
  const win = getCurrentWindow();
  try {
    await win.destroy();
  } catch {
    await win.close().catch(() => {});
  }
}

function watchEnvironment() {
  window.addEventListener("online", () => useStore.setState({ online: true }));
  window.addEventListener("offline", () => useStore.setState({ online: false }));
  window.addEventListener("error", (e) => void api.logEvent("ERREUR-INTERFACE", `${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => void api.logEvent("ERREUR-INTERFACE", `Promesse rejetée : ${errMsg(e.reason)}`));
  getCurrentWindow().onCloseRequested((e) => {
    if (closing) return;
    e.preventDefault();
    void quitSafely();
  }).catch(() => {});
}

/** Remembers the tabs and display of each open project, to find them again on reopening. */
function watchSessions() {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const last = new Map<string, string>();
  useStore.subscribe((s) => {
    for (const [root, p] of Object.entries(s.projects)) {
      if (!p.tree.length && !p.tabs.length) continue; // not loaded yet
      const snap = { tabs: p.tabs, active: p.active, compileMode: p.compileMode, view: p.view };
      const key = JSON.stringify(snap);
      if (last.get(root) === key) continue;
      last.set(root, key);
      clearTimeout(timers.get(root));
      timers.set(root, setTimeout(() => saveSession(root, snap), 400));
    }
  });
}

/** Opens the folder or file requested by the computer (double-click on a .typ), if any. */
/** `dropped`: folder or .typ file dropped on the home page; otherwise, what the computer requested (double-click). */
export async function openRequested(dropped?: string) {
  const o = await api.openedPath(dropped).catch(() => null);
  if (!o) return false;
  let { root, file } = o;
  if (o.loose) {
    // Opening the whole Desktop or all Downloads as a project would be slow and unreadable.
    const name = basename(o.loose.replace(/\\/g, "/"));
    const answer = await askChoice({
      title: t("Ouvrir « {f} »", { f: name }),
      message: "Ce fichier est posé seul dans un grand dossier. Typhiv travaille avec un dossier par projet. Le plus simple est d'en créer un pour lui : le fichier y est copié, l'original reste où il est.",
      options: [
        { id: "stay", label: "Annuler" },
        { id: "folder", label: "Ouvrir tout le dossier", kind: "plain" },
        { id: "new", label: "Créer un projet", kind: "primary" },
      ],
    });
    if (answer !== "new" && answer !== "folder") return true;
    if (answer === "new") {
      const made = await guard(async () => api.projectFromFile(await api.defaultProjectsDir(), o.loose!));
      if (!made) return true;
      root = made;
      file = "main.typ";
    }
  }
  await openProjectAt(root);
  if (file && getProject(root)) await openFile(root, file);
  return true;
}

/** No project on screen: the home page, or a page covering it. */
export const onFrontPage = (s = useStore.getState()) => s.home || s.teamsPage.open || s.contactsOpen || s.trashOpen || !s.panes.length;

/** Files dropped in the window: into the open project; on the home page, a document is converted, a folder or .typ is opened. */
export async function dropFiles(paths: string[]) {
  if (!paths.length) return;
  if (!onFrontPage()) return importDropped(paths);
  // A window is already open (conversion in progress, question…): it comes first.
  if (useStore.getState().modal) return void toast("info", "Fermez d'abord la fenêtre ouverte, puis glissez à nouveau votre fichier.");
  const doc = paths.find(isImportable);
  if (doc) {
    if (paths.length > 1) toast("info", "Un document à la fois : Typhiv convertit le premier.");
    return importDocument(doc);
  }
  const first = paths[0]!, ext = /\.([^.\\/]+)$/.exec(first)?.[1]?.toLowerCase() ?? "";
  if (["doc", "ppt", "xls"].includes(ext)) return void toast("info", "Ancien format d'Office : ouvrez-le dans Office, enregistrez-le en .docx, .pptx ou .xlsx, puis glissez-le à nouveau.");
  if (!(await openRequested(first))) toast("info", "Ici, glissez un document Word, PowerPoint, Excel, PDF ou LaTeX à convertir, un dossier ou un fichier .typ à ouvrir.");
}

// ───────────────────────── startup ─────────────────────────

export async function init() {
  applyTheme(useStore.getState().theme);
  // Only local reads: the interface appears without waiting for the network or for Git to start.
  const [settings, snippets, user, book] = await Promise.all([
    api.getSettings(),
    api.getSnippets(),
    api.githubUserCached().catch(() => null),
    api.githubAccounts().catch(() => null),
  ]);
  const saved = settings.prefs["uiLang"];
  const lang: UiLang = saved === "fr" || saved === "en" || saved === "de" ? saved : detectLang();
  startI18n(lang);
  rememberLang(lang);
  useStore.setState({ settings, snippets: startersIn(snippets, lang), user, accounts: book?.accounts ?? [], ready: true });
  void api.appInfo().then((info) => { useStore.setState({ info }); void showNewsIfUpdated(info.version); }).catch(() => {});
  void verifyGithub(!!user);
  window.addEventListener("online", () => void verifyGithub(!!useStore.getState().user));
  // Typhiv left open for several days: the sign-in is renewed, and the chosen maximum duration is respected.
  setInterval(() => { const st = useStore.getState(); if (st.user && st.online) void verifyGithub(true); }, 3_600_000);
  api.checkTypstUpdate().then((u) => u.update_available && useStore.setState({ typstUpdate: u })).catch(() => {});
  // Listened to before the first read: a double-click made during startup is not lost.
  // Document that eats up the memory (guard.rs): everything is saved at once, Typhiv may be about to restart.
  await listen<null>("save-now", () => { for (const root of Object.keys(useStore.getState().projects)) void saveAll(root).catch(() => {}); }).catch(() => {});
  await listen<null>("open-path", () => void openRequested()).catch(() => {});
  await openRequested();
  getCurrentWebview()
    .onDragDropEvent((e) => {
      const t = e.payload.type;
      if (t === "enter" || t === "over") useStore.setState({ dropActive: true });
      else if (t === "leave") useStore.setState({ dropActive: false });
      else if (t === "drop") {
        useStore.setState({ dropActive: false });
        void dropFiles(e.payload.paths);
      }
    })
    .catch(() => {});
  watchEnvironment();
  watchSecondWindows();
  watchLayerOps();
  watchNotes();
  setTimeout(warmSpelling, 1500);
  startNotifications();
  setTimeout(() => void checkAppUpdate(), 8000);
  setInterval(() => void checkAppUpdate(), 6 * 3_600_000);
  if (useStore.getState().settings.prefs["tourDone"] !== true) setTimeout(() => { if (!useStore.getState().modal) useStore.setState({ tour: 0 }); }, 1200);
  watchSessions();
  watchTrees();
  watchAccess();
  setInterval(autoSyncTick, 60_000);
  setInterval(() => void simpleTick(), 60_000);
  // Internet is back: in simple mode, the versions kept offline leave at once.
  window.addEventListener("online", () => { if (simpleMode()) for (const r of useStore.getState().panes) if ((getProject(r)?.git?.ahead ?? 0) > 0) void syncNow(r, { silent: true }); });
  // Internet is back: team reminders and messages written offline leave too (and every minute afterwards).
  window.addEventListener("online", () => void sendOutbox());
  setInterval(() => void sendOutbox(), 60_000);
  setInterval(() => void backupTick(), 60_000);
  setInterval(() => void autoVersionTick(), 60_000);
}

export function applyTheme(theme: "dark" | "light") {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("typhive-theme", theme); } catch { /* storage unavailable */ }
}

export function toggleTheme() {
  const theme = useStore.getState().theme === "dark" ? "light" : "dark";
  useStore.setState({ theme });
  applyTheme(theme);
}

/** Looks for a new Typhiv version (if automatic updates are included in this version). */
export async function checkAppUpdate(manual = false) {
  const st = useStore.getState();
  if (!st.info?.updater) return;
  if (!manual && st.settings.prefs["autoUpdate"] === false) return;
  if (!requireOnline(!manual)) return;
  try {
    const u = await api.updaterCheck();
    if (!u) { if (manual) toast("success", "Typhiv est à jour"); return; }
    // The message stays displayed until clicked (or closed): no race against the clock.
    toast("info", t("Typhiv {v} est disponible", { v: u.version }), { label: "Mettre à jour et redémarrer", run: () => void installAppUpdate() }, { sticky: true });
  } catch (e) { if (manual) toast("error", errMsg(e)); }
}


/**
 * Downloads and installs the update, then Typhiv restarts. Progress is displayed ("… 42 %") in a message that
 * stays visible; on failure (network cut…), a clear message offers to try again. A 2nd click starts nothing more.
 */
export async function installAppUpdate() {
  if (installing) return;
  installing = true;
  const id = toast("info", t("Téléchargement de la mise à jour…"), undefined, { sticky: true });
  let stop: (() => void) | undefined;
  try {
    stop = await listen<{ percent: number | null }>("update-progress", (e) => {
      if (typeof e.payload?.percent === "number") setToastText(id, t("Téléchargement de la mise à jour… {p} %", { p: e.payload.percent }));
    }).catch(() => undefined);
    await api.updaterInstall(); // on success, Typhiv restarts and we never get here
    dismissToast(id);
    toast("success", "Typhiv est à jour");
  } catch (e) {
    dismissToast(id);
    toast("error", errMsg(e), { label: "Réessayer", run: () => void installAppUpdate() }, { sticky: true });
  } finally {
    installing = false;
    stop?.();
  }
}

/** "Download the PDF…": the complete guide, at the chosen place. */
export async function saveGuide(lang: GuideLang) {
  const path = await save({ title: t("Télécharger le guide"), defaultPath: GUIDES.find((g) => g.lang === lang)!.file, filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (!path) return;
  const ok = await guard(async () => { await api.guideSave(lang, path); return true; });
  if (ok) toast("success", t("Guide enregistré : {path}", { path }), { label: "Montrer", run: () => void guard(() => revealItemInDir(path)) });
}

export async function openLog() {
  const path = useStore.getState().info?.log_path;
  if (!path) return toast("info", "Le journal n'est pas disponible.");
  await guard(() => revealItemInDir(path));
}

/**
 * "Open the location": the file Explorer opens on the folder containing the project, with the
 * project selected (cloned from GitHub or not). Folder moved or deleted: a clear message.
 */
export async function revealFolder(root: string) {
  try {
    await revealItemInDir(root);
  } catch {
    toast("error", t("Le dossier « {root} » est introuvable : il a peut-être été déplacé ou supprimé.", { root }));
  }
}

export const SUPPORT_EMAIL = "amaury.wailliez@gmail.com";

/** Prepares a report e-mail (version, system, last lines of the log) and copies the full report. */
export async function reportProblem(what = "") {
  const st = useStore.getState();
  const i = st.info;
  let tail = "";
  try { tail = await api.logTail(60); } catch { /* no log */ }
  const report = [
    what ? `Problème : ${what}\n` : "Décrivez ici ce qui s'est passé :\n\n",
    `Typhiv ${i?.version ?? "?"} · Typst ${i?.typst ?? "?"} · ${i?.os ?? navigator.platform} · Git : ${i?.git ?? "non trouvé"}`,
    `Hors ligne : ${st.online ? "non" : "oui"}`,
    "", "── Journal (dernières lignes) ──", tail || "(vide)",
  ].join("\n");
  try { await navigator.clipboard?.writeText(report); } catch { /* ignored */ }
  const body = report.length > 1800 ? report.slice(0, 1800) + "\n[…] (rapport complet copié : collez-le ici avec Ctrl+V)" : report;
  await openExternal(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Typhiv : un souci")}&body=${encodeURIComponent(body)}`);
  toast("info", "Rapport copié dans le presse-papiers : collez-le dans le mail avec Ctrl+V si besoin.");
}

/** Reports an AI answer (required by the Microsoft Store): an e-mail ready to send, which the user reads over first. */
export async function reportAiAnswer(answer: string, model = "") {
  const text = answer.length > 1200 ? answer.slice(0, 1200) + "\n[…]" : answer;
  const body = [t("Dites ici ce qui ne va pas dans cette réponse :"), "", "", `Typhiv ${useStore.getState().info?.version ?? "?"}${model ? ` · ${model}` : ""}`, "", "──", text].join("\n");
  await openExternal(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t("Typhiv : réponse de l'IA à signaler"))}&body=${encodeURIComponent(body)}`);
}

/** Remembers the language so that the welcome screen of index.html knows it from the first paint. */
/**
 * After an update: "What's new" window, once per version. At the very first installation: the author's welcome note.
 * If another window is already open (sign-in, question…), it waits for the next startup.
 */
export async function showNewsIfUpdated(version: string) {
  const { settings, modal, user } = useStore.getState();
  const raw = settings.prefs[SEEN_PREF];
  const seen = typeof raw === "string" ? raw : null;
  if (seen !== null && compareVersions(seen, version) === 0) return;
  const existing = settings.recent_projects.length > 0 || !!user || Object.keys(settings.prefs).some((k) => k !== "uiLang");
  const news = newsToShow(seen, version, existing);
  const first = seen === null && !existing; // very first installation: the welcome note alone
  if (news.length || first) {
    if (modal || (first && useStore.getState().tour !== null)) return;
    useStore.setState({ modal: { type: "whats-new", news } });
  }
  await setPref(SEEN_PREF, version);
}

/** Command palette: see the news of the latest versions again. */
export const showNews = () => useStore.setState({ modal: { type: "whats-new", news: NEWS.slice(0, 3) } });

function rememberLang(l: UiLang) {
  try { localStorage.setItem("typhive-lang", l); } catch { /* storage unavailable */ }
}

export async function setUiLang(l: UiLang) {
  setLang(l);
  useStore.setState((s) => ({ snippets: startersIn(s.snippets, l) }));
  rememberLang(l);
  await saveSettingsPatch({ prefs: { ...useStore.getState().settings.prefs, uiLang: l } });
  useStore.setState((s) => ({ spellRev: s.spellRev + 1 }));
}
