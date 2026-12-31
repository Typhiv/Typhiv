// Frame around the work areas: temporary messages, Git progress, order of the panels, status bar.
import { useEffect, useMemo, useRef, useState } from "react";
import { VIDEO_URL } from "../lib/guide";
import { shortcutOf, type ActionId } from "../lib/keymap";
import { dirtyPaths } from "../store";
import {
  changeReminder, closePages, openReview, showNews, copyToEdit, openContacts, openTrash, openTeams, openMention, openPinnedFile, togglePinFolder, exportDoc, startMerge, exportWeb, goHome, exportPdf, formatCurrent, setPref, openProjectAt, pickAndOpenProject, compileAgain, saveAll, toggleTheme, openExternal, setView, setCompileMode, importDocument, openVisualDiff, closeAllTabs,
} from "../actions";
import { dismissToast, holdToast, releaseToast, useStore, type Panel } from "../store";
import type { GitStatus } from "../api";
import { gitSignal } from "../lib/git-signal";
import { activityTitle, SLOW_MS, useGitJobs, visibleGitJobs } from "../lib/git-activity";
import { PINNED_FILES_PREF, PINNED_PREF, isPinned, pinnedFileLabel, pinnedFiles, pinnedFolders, pinnedLabels } from "../lib/pinned";
import { RailButton } from "./Rail";
import { SlideAlert } from "./SlideAlert";
import { looksLikeSlides } from "../lib/export-memory";
import { Btn, cx } from "./ui";
import { panelAllowed } from "../lib/readonly";
import { duration } from "../lib/duration";
import { previewPages, STEPS_HINT } from "../lib/slides";
import { useCalmBusy } from "../lib/calm-busy";
import { currentLang, t, type UiLang } from "../i18n";
import { answerInvitation, dismissNotice, fetchNewVersions, orgInvitationUrl, pollNotifications } from "../notifications";
import { translateDiag, translateHint } from "../lib/typst-errors";
import { applyQuickFix, explainError, fixesFor, fixLabel } from "../actions/fixes";

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-8 right-4 z-[60] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} onMouseEnter={() => holdToast(t.id)} onMouseLeave={() => releaseToast(t.id)} className={cx("pointer-events-auto rounded border bg-raise px-3 py-2 shadow-lg", t.kind === "error" ? "border-bad" : t.kind === "success" ? "border-ok" : "border-line")}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{t.text}</div>
            <button aria-label="Fermer" className="text-dim hover:text-fg" onClick={() => dismissToast(t.id)}>✕</button>
          </div>
          {t.action && <button className="mt-1.5 rounded bg-acc px-2.5 py-1 text-[12px] font-medium text-[var(--on-acc)]" onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button>}
          {t.details && (
            <details className="mt-1.5 text-[11px] text-dim">
              <summary className="cursor-pointer">Détail technique</summary>
              <div className="mt-1 select-text break-words font-mono">{t.details}</div>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Small "Git is working…" window (bottom centre) during a download, a push, a publication… that takes time
 * ("Typhiv is working…" for an export, a template, an archive).
 * It blocks nothing: one can keep writing. It disappears by itself at the end (the result arrives as a notification).
 */
export function GitActivity({ at }: { at?: number }) {
  const jobs = useGitJobs();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!jobs.length || at !== undefined) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [jobs.length, at]);
  const shown = visibleGitJobs(jobs, at ?? now);
  if (!shown.length) return null;
  const longest = Math.max(...shown.map((j) => j.seconds));
  return (
    <div className="pointer-events-none fixed bottom-8 left-1/2 z-[61] w-[26rem] max-w-[calc(100vw-2rem)] -translate-x-1/2" role="status" aria-live="polite" data-git-activity>
      <div className="flex items-start gap-3 rounded-lg border border-acc bg-raise px-4 py-3 shadow-xl">
        <span aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin rounded-full border-2 border-acc/30 border-t-acc motion-reduce:animate-none" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{t(activityTitle(shown))}</div>
          {shown.map((j) => (
            <div key={j.label} className="text-[13px]">{t(j.label)} <span className="text-dim tabular-nums">{t("{0} s", { 0: j.seconds })}</span></div>
          ))}
          <div className="mt-1 text-[12px] text-dim">
            {longest * 1000 >= SLOW_MS ? t("La connexion semble lente. Votre travail est en sécurité sur l'ordinateur : vous pouvez continuer à écrire.") : t("Vous pouvez continuer à écrire pendant ce temps.")}
          </div>
        </div>
      </div>
    </div>
  );
}

const PANELS: [Panel, string][] = [["files", "Fichiers"], ["search", "Recherche"], ["git", "Git"], ["snippets", "Snippets"], ["symbols", "Symboles"], ["refs", "Bibliographie"], ["comments", "Commentaires"], ["spell", "Orthographe"], ["outline", "Plan"], ["format", "Mise en forme"], ["share", "Partage"], ["ai", "Assistant IA"]];

/** Order of the panels chosen by the user (preference `panelOrder`), completed with the new panels. */
export function orderedPanels(prefs: Record<string, unknown>): [Panel, string][] {
  const saved = Array.isArray(prefs["panelOrder"]) ? (prefs["panelOrder"] as string[]) : [];
  const byKey = new Map(PANELS);
  const out: [Panel, string][] = [];
  for (const k of saved) { const l = byKey.get(k as Panel); if (l && !out.some((o) => o[0] === k)) out.push([k as Panel, l]); }
  for (const p of PANELS) if (!out.some((o) => o[0] === p[0])) out.push(p);
  return out;
}

/** Home page buttons that can be moved (preference `homeOrder`); "Home" stays at the top. */
const HOME = ["teams", "contacts", "trash", "snippets"] as const;
type BarKey = Panel | (typeof HOME)[number];
export function homeButtons(prefs: Record<string, unknown>): BarKey[] {
  const saved = Array.isArray(prefs["homeOrder"]) ? (prefs["homeOrder"] as string[]) : [];
  return [...new Set([...saved.filter((k) => (HOME as readonly string[]).includes(k)), ...HOME])] as BarKey[];
}

/** New order when `key` is dropped at place `to` (counted in `visible`). The buttons hidden right now go to the end. */
export function movedOrder<K extends string>(visible: K[], all: K[], key: K, to: number): K[] {
  const out = visible.filter((k) => k !== key);
  out.splice(to > visible.indexOf(key) ? to - 1 : to, 0, key);
  return [...out, ...all.filter((k) => !visible.includes(k))];
}

export function ActivityBar() {
  const prefs = useStore((s) => s.settings.prefs);
  const order = useMemo(() => orderedPanels(prefs), [prefs]);
  const [drag, setDrag] = useState<{ key: BarKey; to: number } | null>(null);
  const suppress = useRef(false);
  const hasProject = useStore((s) => s.panes.length > 0);
  const startDrag = (e: React.MouseEvent, key: BarKey) => {
    if (e.button !== 0) return;
    const y0 = e.clientY;
    let moved = false;
    const target = (y: number) => {
      const els = Array.from(document.querySelectorAll<HTMLElement>("[data-panel-btn]"));
      let to = els.length;
      for (let i = 0; i < els.length; i++) { const r = els[i]!.getBoundingClientRect(); if (y < r.top + r.height / 2) { to = i; break; } }
      return to;
    };
    const move = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientY - y0) < 6) return;
      moved = true;
      setDrag({ key, to: target(ev.clientY) });
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setDrag(null);
      if (!moved) return;
      suppress.current = true;
      setTimeout(() => (suppress.current = false), 0);
      const visible = Array.from(document.querySelectorAll<HTMLElement>("[data-panel-btn]")).map((el) => el.dataset.panelBtn as BarKey);
      const all = hasProject ? order.map((o) => o[0] as BarKey) : homeButtons(prefs);
      void setPref(hasProject ? "panelOrder" : "homeOrder", movedOrder(visible, all, key, target(ev.clientY)));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const readOnly = useStore((s) => !!s.readOnly[s.panes[s.focus] ?? s.panes[0] ?? ""]);
  const wanted = useStore((s) => s.panel);
  const panel = panelAllowed(wanted, readOnly) ? wanted : "files";
  const open = useStore((s) => s.sidebarOpen);
  const theme = useStore((s) => s.theme);
  const git = useStore((s) => { const r = s.panes[s.focus]; return r ? s.projects[r]?.git : null; });
  const changes = git && !readOnly ? git.files.length : 0;
  const local = useStore((s) => s.settings.prefs["localMode"] === true);
  const aiOn = useStore((s) => s.settings.prefs["aiEnabled"] === true);
  const isHome = useStore((s) => s.home);
  const teamsOpen = useStore((s) => s.teamsPage.open);
  const contactsOpen = useStore((s) => s.contactsOpen);
  const trashOpen = useStore((s) => s.trashOpen);
  const binned = useStore((s) => s.trashCount[s.panes[s.focus] ?? s.panes[0] ?? ""] ?? 0);
  const pageOpen = teamsOpen || contactsOpen || trashOpen;
  const signedIn = useStore((s) => !!s.user);
  const unread = useStore((s) => s.notices.reduce((k, n) => k + (n.kind === "topic" ? 1 : 0), 0));
  const names = prefs["barNames"] !== false;
  const show = (k: Panel) => { if (suppress.current) return; closePages(); useStore.setState(open && panel === k && !isHome && !pageOpen ? { sidebarOpen: false } : { panel: k, sidebarOpen: true, home: false }); };
  type Item = { k: BarKey; title: string; active: boolean; badge?: number; onClick: () => void };
  const page = (f: () => void) => () => { if (!suppress.current) f(); };
  const pages: Partial<Record<BarKey, Item | false>> = {
    teams: signedIn && !local && (!hasProject || teamsOpen) && { k: "teams", title: "Équipes : organigramme, projets, rappels et discussions", active: teamsOpen, badge: unread, onClick: page(() => (teamsOpen ? closePages() : openTeams())) },
    contacts: !local && (!hasProject || contactsOpen) && { k: "contacts", title: "Mes contacts : donner un surnom à vos collègues", active: contactsOpen, onClick: page(() => (contactsOpen ? closePages() : openContacts())) },
    // Requested by the user: in an open project, only if something from THIS project was deleted.
    trash: (!hasProject || trashOpen || (binned > 0 && !readOnly)) && { k: "trash", title: "Corbeille : retrouver un fichier supprimé", active: trashOpen, onClick: page(() => (trashOpen ? closePages() : openTrash())) },
  };
  const tool = ([k, label]: [Panel, string]): Item => ({ k, title: k === "git" ? "Versions et synchronisation (Git)" : label, active: open && panel === k && !pageOpen, badge: k === "git" ? changes : 0, onClick: () => show(k) });
  const list: Item[] = hasProject
    ? order.filter(([k]) => (k !== "ai" || aiOn) && panelAllowed(k, readOnly) && !(local && (k === "git" || k === "share"))).map(tool)
    : homeButtons(prefs).map((k) => (k === "snippets" ? tool([k, "Snippets"]) : pages[k])).filter((x): x is Item => !!x);
  const mark = (k: BarKey, i: number) => cx(drag?.key === k && "opacity-40", drag && drag.to === i && drag.key !== k && "border-t-2 border-acc", drag && drag.to === list.length && i === list.length - 1 && "border-b-2 border-acc");
  return (
    <nav className={cx("rail", names && "has-names")}>
      <RailButton k="home" data-tour="home" title="Fermer le projet et revenir à la page de démarrage" active={hasProject ? isHome : !pageOpen && !(open && panel === "snippets")} onClick={() => void goHome()} />
      {/* While writing, the bar only shows the project's tools: teams and contacts are on the home page. */}
      {hasProject && Object.values(pages).map((x) => x && <RailButton key={x.k} {...x} data-tour={x.k} />)}
      <div className="rail-tools">
        {list.map((x, i) => (
          <RailButton key={x.k} {...x} data-tour={x.k} data-panel-btn={x.k} title={t(x.title) + t(" (glisser pour changer l'ordre)")} onMouseDown={(e) => startDrag(e, x.k)} className={mark(x.k, i)} />
        ))}
      </div>
      <div className="rail-end">
        <NoticeBell />
        <RailButton k="theme" small title="Thème clair/sombre" onClick={toggleTheme} icon={<span aria-hidden className="text-[16px] leading-none">{theme === "dark" ? "☾" : "☀"}</span>} />
        <RailButton k="settings" small data-tour="settings" title="Réglages" onClick={() => useStore.setState({ modal: { type: "settings" } })} />
        <RailButton k="help" small title="Aide : comment ça marche (F1)" onClick={() => useStore.setState({ modal: { type: "help" } })} icon={<span aria-hidden className="text-[16px] font-semibold leading-none">?</span>} />
      </div>
    </nav>
  );
}

export { SpellMenu } from "./SpellMenu";

function NoticeBell() {
  const n = useStore((s) => s.notices.length);
  return <RailButton k="bell" small data-tour="bell" title="Notifications" badge={n} onClick={() => useStore.setState((s) => ({ noticesOpen: !s.noticesOpen }))} />;
}

/** "Refresh" button: fetches invitations and others' new versions now. */
export function RefreshBtn({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button className={cx("rounded px-2 py-0.5 text-[12px] text-dim hover:bg-raise hover:text-fg disabled:opacity-50", className)} disabled={busy} title="Vérifier maintenant les invitations GitHub et les nouvelles versions de vos collaborateurs"
      onClick={() => { setBusy(true); void pollNotifications(true).finally(() => setBusy(false)); }}>{busy ? "Actualisation…" : "↻ Actualiser"}</button>
  );
}

export function NoticesPanel() {
  const open = useStore((s) => s.noticesOpen);
  const notices = useStore((s) => s.notices);
  if (!open) return null;
  return (
    <div className="fixed bottom-10 left-14 z-[65] max-h-[70vh] w-[360px] overflow-auto rounded-lg border border-line bg-pane p-2 shadow-2xl" role="dialog" aria-label="Notifications">
      <div className="flex items-center gap-2 px-2 py-1"><span className="text-[13px] font-semibold">Notifications</span><RefreshBtn className="ml-auto" /><button className="text-dim hover:text-fg" aria-label="Fermer" onClick={() => useStore.setState({ noticesOpen: false })}>✕</button></div>
      {notices.length === 0 && <div className="px-2 py-3 text-[12px] text-dim">Rien de nouveau. Typhiv vérifie les invitations, les nouvelles versions et les fichiers réservés par vos collaborateurs toutes les 2 minutes et chaque fois que vous revenez sur la fenêtre. Ces annonces disparaissent une fois synchronisé. Le bouton « Actualiser » le fait tout de suite.</div>}
      {notices.map((n) => (
        <div key={n.id} className="mb-1 rounded bg-raise p-2">
          <div className="text-[12px] font-medium" data-no-i18n>{n.title}</div>
          <div className="whitespace-pre-line text-[11px] text-dim" data-no-i18n>{n.detail}</div>
          <div className="mt-1.5 flex flex-wrap gap-1 [&>button]:whitespace-nowrap">
            {n.kind === "invitation" ? (
              <>
                <Btn kind="primary" onClick={() => void answerInvitation(n, true)}>Accepter</Btn>
                <Btn onClick={() => void answerInvitation(n, false)}>Refuser</Btn>
              </>
            ) : n.kind === "org-invitation" ? (
              <Btn kind="primary" onClick={() => { if (n.org) void openExternal(orgInvitationUrl(n.org)); }}>Répondre sur GitHub</Btn>
            ) : n.kind === "task-done" ? (
              <Btn kind="primary" onClick={() => { dismissNotice(n.id); useStore.setState({ noticesOpen: false }); if (n.org && n.review) void openReview(n.org, n.review.project, n.review.file); else openTeams(n.org, n.sub ?? null); }}>Voir</Btn>
            ) : n.kind === "reminder" ? (
              <>
                {n.review && <Btn kind="primary" onClick={() => { const { org, review } = n; useStore.setState({ noticesOpen: false }); if (org && review) void openReview(org, review.project, review.file); }}>Ouvrir le texte</Btn>}
                <Btn kind={n.review ? undefined : "primary"} onClick={() => { const { org, reminderId } = n; if (org && reminderId) void changeReminder(org, n.sub ?? null, { kind: "set_done", id: reminderId, done: true }).then((ok) => ok && dismissNotice(n.id)); }}>✓ C'est fait</Btn>
                <Btn onClick={() => { openTeams(n.org, n.sub ?? null); }}>Voir les rappels</Btn>
              </>
            ) : n.kind === "mention" ? (
              <Btn kind="primary" onClick={() => { const { root } = n; if (!root) return; useStore.setState({ noticesOpen: false }); dismissNotice(n.id); void openMention(root, n.path, n.line); }}>Voir</Btn>
            ) : n.kind === "topic" ? (
              <Btn kind="primary" onClick={() => { const { org, topic } = n; if (org && topic) useStore.setState({ noticesOpen: false, modal: { type: "discussion", org, sub: n.sub ?? null, number: topic.number } }); }}>Lire</Btn>
            ) : n.kind === "claim" ? (
              <Btn kind="primary" onClick={() => { const { root, path } = n; if (root && path) void import("../actions").then((m) => m.openFile(root, path)); useStore.setState({ noticesOpen: false }); }}>Voir le fichier</Btn>
            ) : (
              <Btn kind="primary" onClick={() => void fetchNewVersions(n)}>Récupérer ces versions</Btn>
            )}
            <Btn kind="ghost" onClick={() => dismissNotice(n.id)}>Ignorer</Btn>
          </div>
        </div>
      ))}
    </div>
  );
}

const GIT_LOGO = "M23.546 10.93L13.067.452c-.604-.603-1.582-.603-2.188 0L8.708 2.627l2.76 2.76c.645-.215 1.379-.07 1.889.441.516.515.658 1.258.438 1.9l2.658 2.66c.645-.223 1.387-.078 1.9.435.721.72.721 1.884 0 2.604-.719.719-1.881.719-2.6 0-.539-.541-.674-1.337-.404-1.996L12.86 8.955v6.525c.176.086.342.203.488.348.713.721.713 1.883 0 2.6-.719.721-1.889.721-2.609 0-.719-.719-.719-1.879 0-2.598.182-.18.387-.316.605-.406V8.835c-.217-.091-.424-.222-.6-.401-.545-.545-.676-1.342-.396-2.009L7.636 3.7.45 10.881c-.6.605-.6 1.584 0 2.189l10.48 10.477c.604.604 1.582.604 2.186 0l10.43-10.43c.605-.603.605-1.582 0-2.187";
const SIGNAL_COLOR = { ok: "text-ok", send: "text-warn", receive: "text-bad", none: "text-dim" } as const;

/** Git logo at the bottom right: green = up to date, orange = to save or send, red = to receive. A click opens the Git panel and checks again. */
function GitBadge({ git, className }: { git: GitStatus; className?: string }) {
  const readOnly = useStore((s) => !!s.readOnly[s.panes[s.focus] ?? s.panes[0] ?? ""]);
  const sig = gitSignal(git, readOnly);
  const [busy, setBusy] = useState(false);
  return (
    <button className={cx("flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-raise", SIGNAL_COLOR[sig.level], className)} data-testid="git-signal" data-level={sig.level}
      title={`${t(sig.detail)} ${t("Cliquer pour ouvrir le panneau Git et revérifier.")}`}
      onClick={() => { useStore.setState({ panel: "git", sidebarOpen: true, home: false }); setBusy(true); void pollNotifications(true).finally(() => setBusy(false)); }}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden className={busy ? "animate-pulse" : ""}><path d={GIT_LOGO} /></svg>
      <span className="font-medium">{busy ? t("Vérification…") : t(sig.label)}</span>
    </button>
  );
}

export function StatusBar() {
  const root = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  const p = useStore((s) => (root ? s.projects[root] : undefined));
  const user = useStore((s) => s.user);
  const info = useStore((s) => s.info);
  const online = useStore((s) => s.online);
  const unsaved = p ? dirtyPaths(p).length : 0;
  const diags = p?.compile.diagnostics ?? [];
  const errors = diags.filter((d) => d.severity === "error").length;
  const calm = useCalmBusy(!!p?.compile.busy);
  return (
    <footer className="flex items-center gap-4 border-t border-line bg-pane px-3 py-1 text-[11px] text-dim">
      {p && <>
        <button onClick={() => useStore.setState((s) => ({ problemsOpen: !s.problemsOpen }))} className={errors ? "text-bad" : diags.length ? "text-warn" : "text-ok"}>
          {errors ? `✖ ${errors} erreur(s)` : diags.length ? `⚠ ${diags.length} avertissement(s)` : "✔ Aucune erreur"}
        </button>
        <span className="inline-block min-w-[9rem] whitespace-nowrap tabular-nums">{calm ? "Compilation…" : p.compile.done ? `Compilé en ${duration(p.compile.waited)}` : ""}</span>
        {p.compile.done && p.compile.pages.length > 0 && <span title={previewPages(p.compile.pages).length < p.compile.pages.length ? STEPS_HINT : "Mots du texte affiché (le code n'est pas compté) et pages"}>{p.compile.words.toLocaleString()} mots · {t(previewPages(p.compile.pages).length > 1 ? "{n} pages" : "{n} page", { n: previewPages(p.compile.pages).length })}</span>}
        {root && <SlideAlert root={root} />}
        <span className={unsaved ? "text-warn" : ""} title={unsaved ? "Ctrl+S pour enregistrer tout de suite" : "Tous les fichiers sont sur le disque"}>
          {unsaved ? `● ${unsaved} fichier${unsaved > 1 ? "s" : ""} non enregistré${unsaved > 1 ? "s" : ""}` : "✓ Enregistré"}
        </span>
        {p.git?.is_repo && <span>⎇ {p.git.branch}{p.git.ahead ? ` ↑${p.git.ahead}` : ""}{p.git.behind ? ` ↓${p.git.behind}` : ""}</span>}
      </>}
      {!online && <span className="ml-auto text-warn" title="Les actions GitHub attendent le retour d'internet. Tout le reste fonctionne.">Hors ligne</span>}
      {p?.git?.is_repo && <GitBadge git={p.git} className={online ? "ml-auto" : ""} />}
      <span className={online || p?.git?.is_repo ? "" : "ml-auto"}>{user ? `GitHub : @${user.login}` : "GitHub : non connecté"}</span>
      <span>Typst {info?.typst}</span>
    </footer>
  );
}

function useDiagText() {
  const pref = useStore((s) => s.settings.prefs["uiLang"]);
  const lang = (pref === "en" || pref === "de" || pref === "fr" ? pref : currentLang()) as UiLang;
  return { diag: (m: string) => translateDiag(m, lang), hint: (m: string) => translateHint(m, lang), lang };
}

export function ProblemsPanel() {
  const ui = useDiagText();
  const root = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  const p = useStore((s) => (root ? s.projects[root] : undefined));
  const open = useStore((s) => s.problemsOpen);
  const aiOn = useStore((s) => s.settings.prefs["aiEnabled"] === true);
  if (!open || !p || !root) return null;
  // First safe fix of each error, if the file's text is known (tab already open).
  const fixes = p.compile.diagnostics.map((d) => {
    const text = d.file ? p.buffers[d.file] : undefined;
    return d.file && text !== undefined ? fixesFor(root, d.file, text, [d])[0]![0] : undefined;
  });
  const go = async (file: string | null, line: number, column: number) => {
    const { openFile } = await import("../actions");
    const { editors } = await import("../lib/bridge");
    if (!file) return;
    await openFile(root, file);
    setTimeout(() => editors[root]?.goTo(line, column), 50);
  };
  return (
    <div className="max-h-48 overflow-auto border-t border-line bg-pane">
      {p.compile.diagnostics.length === 0 && <div className="px-3 py-2 text-dim">Aucun problème.</div>}
      {p.compile.diagnostics.map((d, i) => (
        <div key={i} className="group flex items-start hover:bg-raise">
        <button onClick={() => void go(d.file, d.line, d.column)} className="flex min-w-0 flex-1 gap-2 px-3 py-1 text-left">
          <span className={d.severity === "error" ? "text-bad" : "text-warn"}>{d.severity === "error" ? "✖" : "⚠"}</span>
          <span className="min-w-0 flex-1" data-no-i18n>
            {ui.diag(d.message).text}
            {ui.diag(d.message).original && <span className="block text-[10px] text-dim opacity-70">{d.message}</span>}
            {d.hints.map((h) => <span key={h} className="block text-[11px] text-dim">{ui.hint(h).text}{ui.hint(h).original && <span className="block text-[10px] opacity-70">{h}</span>}</span>)}
          </span>
          <span className="font-mono text-[11px] text-dim">{d.file}:{d.line}</span>
        </button>
        {fixes[i] && d.file && <button className="mr-2 mt-1 shrink-0 rounded bg-pane px-1.5 text-[11px] text-ok hover:underline" data-fix data-no-i18n
          title={t("Corriger en un clic, sans IA ni internet (Ctrl+Z pour annuler)")} onClick={() => void applyQuickFix(root, d.file!, p.buffers[d.file!]!, fixes[i]!)}>🔧 {fixLabel(fixes[i]!)}</button>}
        {aiOn && <button className="mr-2 mt-1 shrink-0 rounded bg-pane px-1.5 text-[11px] text-acc hover:underline" data-explain
          title="Mode débogage Typst : l'IA explique cette erreur simplement et propose la correction" onClick={() => void explainError(root, d)}>🐞 Expliquer</button>}
        </div>
      ))}
    </div>
  );
}

export function Banners() {
  const up = useStore((s) => s.typstUpdate);
  const info = useStore((s) => s.info);
  const [hidden, setHidden] = useState(false);
  return (
    <>
      {info && !info.git && <div className="bg-bad/15 px-3 py-1.5 text-bad">Git est introuvable : l'historique et le partage sont désactivés. Installez Git puis relancez Typhiv.</div>}
      {up && !hidden && (
        <div className="flex items-center gap-2 bg-warn/15 px-3 py-1.5 text-warn">
          Typst {up.latest} est sorti (vous avez {up.current}). Il sera inclus dans la prochaine mise à jour de Typhiv.
          <button className="underline" onClick={() => void openExternal(up.url)}>Notes de version</button>
          <button className="ml-auto" onClick={() => setHidden(true)}>✕</button>
        </div>
      )}
    </>
  );
}

export { Welcome } from "./Home";

interface Cmd { label: string; key?: ActionId; run: () => void }

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen);
  const root = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  const p = useStore((s) => (root ? s.projects[root] : undefined));
  const snippets = useStore((s) => s.snippets);
  const prefs = useStore((s) => s.settings.prefs);
  const pinnedRaw = prefs[PINNED_PREF];
  const pinnedFilesRaw = useStore((s) => s.settings.prefs[PINNED_FILES_PREF]);
  const signedIn = useStore((s) => !!s.user);
  const readOnly = useStore((s) => !!(root && s.readOnly[root]));
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  useEffect(() => { if (open) { setQ(""); setSel(0); } }, [open]);
  const cmds = useMemo<Cmd[]>(() => {
    const list: Cmd[] = [
      { label: "Nouveau projet", run: () => useStore.setState({ modal: { type: "welcome-new" } }) },
      { label: "Ouvrir un dossier…", run: () => void pickAndOpenProject() },
      { label: "Importer un document (Word, PowerPoint, Excel, PDF, LaTeX)…", run: () => void importDocument() },
      { label: "Cloner depuis GitHub…", run: () => useStore.setState({ modal: { type: "clone" } }) },
      { label: "Mes modèles (renommer, modifier, dupliquer)…", run: () => useStore.setState({ modal: { type: "my-templates" } }) },
      { label: "Gérer Git et GitHub (nettoyer, débrancher, supprimer)…", run: () => useStore.setState({ modal: { type: "git-manage" } }) },
      ...(signedIn && !root ? [{ label: "Équipes (organigramme, projets, rappels, discussions)", run: () => openTeams() }] : []),
      ...(!root ? [{ label: "Mes contacts", run: openContacts }] : []),
      { label: "Basculer le thème", run: toggleTheme },
      { label: "Se connecter à GitHub", run: () => useStore.setState({ modal: { type: "login" } }) },
      { label: "Réglages", run: () => useStore.setState({ modal: { type: "settings" } }) },
      { label: "Guide complet de Typhiv (PDF)", run: () => useStore.setState({ modal: { type: "guide" } }) },
      { label: "Vidéo de présentation de Typhiv (sur GitHub, 10 min)", run: () => void openExternal(VIDEO_URL) },
      { label: "Quoi de neuf ? (nouveautés de Typhiv)", run: showNews },
    ];
    const pins = pinnedFolders({ [PINNED_PREF]: pinnedRaw });
    pinnedLabels(pins).forEach((name, i) => list.push({ label: t("Ouvrir le dossier épinglé : {name}", { name }), run: () => void openProjectAt(pins[i]!) }));
    for (const f of pinnedFiles({ [PINNED_FILES_PREF]: pinnedFilesRaw })) {
      const { name, project } = pinnedFileLabel(f);
      list.push({ label: t("Ouvrir le fichier épinglé : {name} ({project})", { name, project }), run: () => void openPinnedFile(f) });
    }
    if (root) list.push({ label: isPinned(pins, root) ? t("Désépingler ce dossier") : t("Épingler ce dossier"), run: () => void togglePinFolder(root) });
    for (const [k, l] of PANELS) if (panelAllowed(k, readOnly)) if (k !== "ai" || useStore.getState().settings.prefs["aiEnabled"] === true) list.push({ label: `Afficher : ${l}`, run: () => useStore.setState({ panel: k, sidebarOpen: true }) });
    if (root && p) {
      list.push(
        { label: "Mode présentation (plein écran)", key: "present" as const, run: () => useStore.setState({ presenting: true }) },
        ...(readOnly ? [{ label: "Faire ma copie modifiable…", run: () => void copyToEdit(root) }] : [
          { label: "Mettre le code en forme", key: "formatCode" as const, run: () => void formatCurrent() },
          ...(p.active && p.buffers[p.active] !== undefined ? [{ label: "Historique du fichier ouvert (comparer, reprendre un passage)", run: () => useStore.setState({ modal: { type: "file-history", root, path: p.active! } }) }] : []),
          { label: "Comparer deux versions en images", run: () => void openVisualDiff(root) },
          { label: "Outils du projet (zip, polices, vérifier les fichiers…)", run: () => useStore.setState({ modal: { type: "tools", root } }) },
        ]),
        { label: "Ouverture rapide : fichier, titre, étiquette", key: "quickOpen" as const, run: () => useStore.setState({ quickOpen: true }) },
        { label: "Réinitialiser l'ordre des panneaux", run: () => void setPref("panelOrder", null).then(() => setPref("homeOrder", null)) },
        ...(p.tabs.length ? [{ label: "Fermer tous les fichiers ouverts", run: () => void closeAllTabs(root) }] : []),
        { label: "Exporter en PDF…", run: () => void exportPdf(root, "ask") },
        { label: "Exporter en PDF/A (archivage)…", run: () => void exportDoc(root, "pdfa", "ask") },
        { label: "Exporter en PDF accessible (PDF/UA)…", run: () => useStore.setState({ modal: { type: "access", root } }) },
        ...(looksLikeSlides(p.compile.pages) ? [{ label: "Trier les diapositives…", run: () => useStore.setState({ modal: { type: "slide-sorter", root } }) }, ...(readOnly ? [] : [{ label: "Thème de la présentation…", run: () => useStore.setState({ modal: { type: "theme-picker", root } }) }])] : []),
        ...(readOnly ? [] : [{ label: "Publipostage : un PDF par personne…", run: () => void startMerge(root) }, { label: "Insérer un graphique (Excel, CSV)…", run: () => useStore.setState({ modal: { type: "chart-picker", root } }) }]),
        { label: "Carte des renvois (qui parle de quelle figure)", run: () => useStore.setState({ modal: { type: "ref-map", root } }) },
        { label: "Prêt à rendre ? (vérifier avant d'envoyer)", run: () => useStore.setState({ modal: { type: "ready", root } }) },
        { label: "Enregistrer le projet comme modèle…", run: () => useStore.setState({ modal: { type: "save-template", root } }) },
        { label: "Exporter vers PowerPoint, Word ou Excel…", run: () => useStore.setState({ modal: { type: "export-office", root } }) },
        { label: "Exporter en images PNG…", run: () => void exportDoc(root, "png", "ask") },
        { label: "Exporter en images SVG…", run: () => void exportDoc(root, "svg", "ask") },
        { label: "Exporter le polycopié des diapositives (PDF)…", run: () => void exportDoc(root, "handout", "ask") },
        { label: "Exporter le polycopié avec les notes (PDF)…", run: () => void exportDoc(root, "handout-notes", "ask") },
        { label: "Exporter en présentation web (dossier avec les vidéos)…", run: () => void exportWeb(root) },
        { label: "Compiler maintenant", key: "compile" as const, run: () => void compileAgain(root) },
        { label: "Enregistrer tout", key: "save" as const, run: () => void saveAll(root) },
        { label: "Compiler le fichier principal", run: () => setCompileMode(root, "main") },
        { label: "Compiler le fichier ouvert", run: () => setCompileMode(root, "current") },
        { label: "Afficher : code seul", run: () => setView(root, "code") },
        { label: "Afficher : aperçu seul", run: () => setView(root, "preview") },
        { label: "Afficher : code et aperçu", run: () => setView(root, "both") },
      );
    }
    return list;
  }, [root, p, pinnedRaw, pinnedFilesRaw, signedIn, readOnly]);
  void snippets;
  if (!open) return null;
  const shown = cmds.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));
  const close = () => useStore.setState({ paletteOpen: false });
  const run = (c?: Cmd) => { close(); c?.run(); };
  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/40 pt-24" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="h-fit w-[520px] overflow-hidden rounded-lg border border-line bg-pane shadow-2xl">
        <input autoFocus value={q} placeholder="Tapez une commande…" onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, shown.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            else if (e.key === "Enter") run(shown[sel]);
          }} className="w-full border-b border-line px-4 py-3 text-[14px]" />
        <div className="max-h-80 overflow-auto py-1">
          {shown.map((c, i) => (
            <button key={c.label} onMouseEnter={() => setSel(i)} onClick={() => run(c)} className={cx("flex w-full justify-between px-4 py-1.5 text-left", i === sel && "bg-raise")}>
              {c.label}<span className="text-[11px] text-dim" data-no-i18n>{c.key && shortcutOf(c.key, prefs)}</span>
            </button>
          ))}
          {!shown.length && <div className="px-4 py-2 text-dim">Aucune commande.</div>}
        </div>
      </div>
    </div>
  );
}
