// Démarrage et fermeture de l'application, thème, langue, mises à jour, signalement d'un problème.
// (Partie de src/actions.ts : les composants importent toujours depuis « ../actions ».)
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
import { basename } from "../lib/tree";
import { save } from "../lib/dialog";
import { GUIDES, type GuideLang } from "../lib/guide";
import { autoSyncTick, simpleTick, simpleMode, syncNow, backupTick, autoVersionTick } from "./auto";
import { verifyGithub } from "./github";
import { sendOutbox } from "./team";
import { closeSecondWindows, watchSecondWindows } from "./windows";
import { compareVersions, newsToShow, NEWS, SEEN_PREF } from "../lib/whats-new";

// ───────────────────────── fermeture, journal, hors ligne ─────────────────────────

/** La fenêtre se ferme pour de bon (après les questions). */
let closing = false;
/** Les questions de fermeture sont affichées : un 2e clic sur ✕ ne ferme pas sans réponse. */
let asking = false;
/** Une mise à jour de Typhiv est en cours de téléchargement (voir installAppUpdate). */
let installing = false;

/**
 * Fermeture de l'application : tout est enregistré sur le disque, puis on dit où en est le travail. Si des modifications
 * ne sont pas encore sur GitHub (ou dans aucune version), ou si un fichier n'a pas pu être enregistré, on demande ;
 * sinon la fenêtre se ferme tout de suite, sans question.
 */
export async function quitSafely() {
  if (closing || asking) return;
  asking = true;
  try {
    // Mise à jour en cours de téléchargement : fermer l'annule sans rien abîmer (elle n'est installée qu'une fois
    // téléchargée en entier et sa signature vérifiée) ; on prévient quand même, pour ne pas la perdre par mégarde.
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
    // Tout est enregistré et rien n'attend d'être envoyé : la fenêtre se ferme sans question.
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

/** Retient les onglets et l'affichage de chaque projet ouvert, pour les retrouver à la réouverture. */
function watchSessions() {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const last = new Map<string, string>();
  useStore.subscribe((s) => {
    for (const [root, p] of Object.entries(s.projects)) {
      if (!p.tree.length && !p.tabs.length) continue; // pas encore chargé
      const snap = { tabs: p.tabs, active: p.active, compileMode: p.compileMode, view: p.view };
      const key = JSON.stringify(snap);
      if (last.get(root) === key) continue;
      last.set(root, key);
      clearTimeout(timers.get(root));
      timers.set(root, setTimeout(() => saveSession(root, snap), 400));
    }
  });
}

/** Ouvre le dossier ou le fichier demandé par l'ordinateur (double-clic sur un .typ), s'il y en a un. */
export async function openRequested() {
  const o = await api.openedPath().catch(() => null);
  if (!o) return;
  let { root, file } = o;
  if (o.loose) {
    // Ouvrir tout le Bureau ou tous les Téléchargements comme un projet serait lent et illisible.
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
    if (answer !== "new" && answer !== "folder") return;
    if (answer === "new") {
      const made = await guard(async () => api.projectFromFile(await api.defaultProjectsDir(), o.loose!));
      if (!made) return;
      root = made;
      file = "main.typ";
    }
  }
  await openProjectAt(root);
  if (file && getProject(root)) await openFile(root, file);
}

// ───────────────────────── démarrage ─────────────────────────

export async function init() {
  applyTheme(useStore.getState().theme);
  // Seulement des lectures locales : l'interface s'affiche sans attendre le réseau ni le lancement de Git.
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
  // Typhiv laissé ouvert plusieurs jours : la connexion est renouvelée, et la durée maximale choisie est respectée.
  setInterval(() => { const st = useStore.getState(); if (st.user && st.online) void verifyGithub(true); }, 3_600_000);
  api.checkTypstUpdate().then((u) => u.update_available && useStore.setState({ typstUpdate: u })).catch(() => {});
  // Écouté avant la première lecture : un double-clic fait pendant le démarrage n'est pas perdu.
  // Document qui dévore la mémoire (guard.rs) : tout est enregistré tout de suite, Typhiv va peut-être se relancer.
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
        void importDropped(e.payload.paths);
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
  // Retour d'internet : en mode simple, les versions gardées hors ligne partent tout de suite.
  window.addEventListener("online", () => { if (simpleMode()) for (const r of useStore.getState().panes) if ((getProject(r)?.git?.ahead ?? 0) > 0) void syncNow(r, { silent: true }); });
  // Retour d'internet : les rappels et messages d'équipe écrits hors ligne partent aussi (et toutes les minutes ensuite).
  window.addEventListener("online", () => void sendOutbox());
  setInterval(() => void sendOutbox(), 60_000);
  setInterval(() => void backupTick(), 60_000);
  setInterval(() => void autoVersionTick(), 60_000);
}

export function applyTheme(theme: "dark" | "light") {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("typhive-theme", theme); } catch { /* stockage indisponible */ }
}

export function toggleTheme() {
  const theme = useStore.getState().theme === "dark" ? "light" : "dark";
  useStore.setState({ theme });
  applyTheme(theme);
}

/** Cherche une nouvelle version de Typhiv (si les mises à jour automatiques sont incluses dans cette version). */
export async function checkAppUpdate(manual = false) {
  const st = useStore.getState();
  if (!st.info?.updater) return;
  if (!manual && st.settings.prefs["autoUpdate"] === false) return;
  if (!requireOnline(!manual)) return;
  try {
    const u = await api.updaterCheck();
    if (!u) { if (manual) toast("success", "Typhiv est à jour"); return; }
    // Le message reste affiché jusqu'à ce qu'on clique (ou qu'on le ferme) : pas de course contre la montre.
    toast("info", t("Typhiv {v} est disponible", { v: u.version }), { label: "Mettre à jour et redémarrer", run: () => void installAppUpdate() }, { sticky: true });
  } catch (e) { if (manual) toast("error", errMsg(e)); }
}


/**
 * Télécharge et installe la mise à jour, puis Typhiv redémarre. L'avancement s'affiche (« … 42 % ») dans un message qui
 * reste visible ; en cas d'échec (réseau coupé…), un message clair propose de réessayer. Un 2e clic ne lance rien de plus.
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
    await api.updaterInstall(); // en cas de réussite, Typhiv redémarre et on n'arrive jamais ici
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

/** « Télécharger le PDF… » : le guide complet, à l'endroit choisi. */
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
 * « Ouvrir l'emplacement » : l'Explorateur de fichiers s'ouvre sur le dossier qui contient le projet, avec le
 * projet sélectionné (cloné depuis GitHub ou non). Dossier déplacé ou supprimé : un message clair.
 */
export async function revealFolder(root: string) {
  try {
    await revealItemInDir(root);
  } catch {
    toast("error", t("Le dossier « {root} » est introuvable : il a peut-être été déplacé ou supprimé.", { root }));
  }
}

export const SUPPORT_EMAIL = "amaury.wailliez@gmail.com";

/** Prépare un mail de signalement (version, système, dernières lignes du journal) et copie le rapport complet. */
export async function reportProblem(what = "") {
  const st = useStore.getState();
  const i = st.info;
  let tail = "";
  try { tail = await api.logTail(60); } catch { /* pas de journal */ }
  const report = [
    what ? `Problème : ${what}\n` : "Décrivez ici ce qui s'est passé :\n\n",
    `Typhiv ${i?.version ?? "?"} · Typst ${i?.typst ?? "?"} · ${i?.os ?? navigator.platform} · Git : ${i?.git ?? "non trouvé"}`,
    `Hors ligne : ${st.online ? "non" : "oui"}`,
    "", "── Journal (dernières lignes) ──", tail || "(vide)",
  ].join("\n");
  try { await navigator.clipboard?.writeText(report); } catch { /* ignoré */ }
  const body = report.length > 1800 ? report.slice(0, 1800) + "\n[…] (rapport complet copié : collez-le ici avec Ctrl+V)" : report;
  await openExternal(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Typhiv : un souci")}&body=${encodeURIComponent(body)}`);
  toast("info", "Rapport copié dans le presse-papiers : collez-le dans le mail avec Ctrl+V si besoin.");
}

/** Signale une réponse de l'IA (demandé par le Microsoft Store) : un mail prêt à envoyer, que l'utilisateur relit avant. */
export async function reportAiAnswer(answer: string, model = "") {
  const text = answer.length > 1200 ? answer.slice(0, 1200) + "\n[…]" : answer;
  const body = [t("Dites ici ce qui ne va pas dans cette réponse :"), "", "", `Typhiv ${useStore.getState().info?.version ?? "?"}${model ? ` · ${model}` : ""}`, "", "──", text].join("\n");
  await openExternal(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t("Typhiv : réponse de l'IA à signaler"))}&body=${encodeURIComponent(body)}`);
}

/** Mémorise la langue pour que l'écran d'accueil de index.html la connaisse dès le premier affichage. */
/**
 * Après une mise à jour : fenêtre « Quoi de neuf », une seule fois par version. Rien à la toute première installation.
 * Si une autre fenêtre est déjà ouverte (connexion, question…), elle attend le prochain démarrage.
 */
export async function showNewsIfUpdated(version: string) {
  const { settings, modal, user } = useStore.getState();
  const raw = settings.prefs[SEEN_PREF];
  const seen = typeof raw === "string" ? raw : null;
  if (seen !== null && compareVersions(seen, version) === 0) return;
  const existing = settings.recent_projects.length > 0 || !!user || Object.keys(settings.prefs).some((k) => k !== "uiLang");
  const news = newsToShow(seen, version, existing);
  if (news.length) {
    if (modal) return;
    useStore.setState({ modal: { type: "whats-new", news } });
  }
  await setPref(SEEN_PREF, version);
}

/** Palette de commandes : revoir les nouveautés des dernières versions. */
export const showNews = () => useStore.setState({ modal: { type: "whats-new", news: NEWS.slice(0, 3) } });

function rememberLang(l: UiLang) {
  try { localStorage.setItem("typhive-lang", l); } catch { /* stockage indisponible */ }
}

export async function setUiLang(l: UiLang) {
  setLang(l);
  useStore.setState((s) => ({ snippets: startersIn(s.snippets, l) }));
  rememberLang(l);
  await saveSettingsPatch({ prefs: { ...useStore.getState().settings.prefs, uiLang: l } });
  useStore.setState((s) => ({ spellRev: s.spellRev + 1 }));
}
