// Root of the main window: startup, keyboard shortcuts, layout (left bar, panel, panes, windows).
import { lazy, Suspense, useEffect } from "react";
import { LocalBoundary } from "./components/ErrorBoundary";
import { allSnippets, closePages, init, insertSnippet, pickAndOpenProject, refreshTreesOnFocus } from "./actions";
import { Modals } from "./components/Modals";
import { ProposalPeek } from "./components/ProposalPeek";
import { ActivityBar, Banners, CommandPalette, GitActivity, NoticesPanel, ProblemsPanel, SpellMenu, StatusBar, Toasts, Welcome } from "./components/Shell";
import { AiMenu } from "./components/AiMenu";
import { SidePanel } from "./components/SidePanel";
import { cx } from "./components/ui";
import { combo } from "./lib/shortcuts";
import { blockPageZoom } from "./lib/pinch";
import { findAction, LATE_ACTIONS, readOverrides } from "./lib/keymap";
import { panelAllowed } from "./lib/readonly";
import { runAction } from "./lib/run-action";
import { FilesPanel } from "./panels/FilesPanel";
import { GitPanel } from "./panels/GitPanel";
import { OutlinePanel } from "./panels/OutlinePanel";
import { SearchPanel } from "./panels/SearchPanel";
import { SharePanel } from "./panels/SharePanel";
import { CommentsPanel } from "./panels/CommentsPanel";
import { RefsPanel } from "./panels/RefsPanel";
import { SpellPanel } from "./panels/SpellPanel";
import { QuickOpen } from "./components/QuickOpen";
import { FormatPanel } from "./panels/FormatPanel";
import { AiPanel } from "./panels/AiPanel";
import { SymbolsPanel } from "./panels/SymbolsPanel";
import { SnippetsPanel } from "./panels/SnippetsPanel";
import { dismissModal, useStore } from "./store";

// Loaded on demand: the editor (CodeMirror), the presentation and the guided tour are not needed to display the home page.
const Pane = lazy(() => import("./components/Pane").then((m) => ({ default: m.Pane })));
const Presentation = lazy(() => import("./components/Presentation").then((m) => ({ default: m.Presentation })));
const TrashPage = lazy(() => import("./components/Trash").then((m) => ({ default: m.TrashPage })));
const ContactsPage = lazy(() => import("./components/Contacts").then((m) => ({ default: m.ContactsPage })));
const TeamsPage = lazy(() => import("./components/TeamsPage").then((m) => ({ default: m.TeamsPage })));
const Tour = lazy(() => import("./components/Tour").then((m) => ({ default: m.Tour })));

const TITLES = { files: "Fichiers", search: "Recherche", git: "Git", snippets: "Snippets", symbols: "Symboles et formules", refs: "Bibliographie et références", comments: "Commentaires de relecture", spell: "Orthographe", outline: "Plan du document", format: "Mise en forme", share: "Partage", ai: "Assistant IA" } as const;

/** Minimum display time of the welcome word, measured from the start of the page load. */
const SPLASH_MIN_MS = 450;

/** The welcome screen lives in index.html (visible before React): here we only fade it out once the application is ready. */
function Splash({ ready }: { ready: boolean }) {
  useEffect(() => {
    if (!ready) return;
    const el = document.getElementById("splash");
    if (!el) return;
    const wait = Math.max(0, SPLASH_MIN_MS - performance.now());
    let t2: ReturnType<typeof setTimeout>;
    const t1 = setTimeout(() => { el.classList.add("leaving"); t2 = setTimeout(() => el.remove(), 300); }, wait);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [ready]);
  return null;
}

export default function App() {
  const ready = useStore((s) => s.ready);
  return <><AppMain /><Splash ready={ready} /></>;
}

function AppMain() {
  const ready = useStore((s) => s.ready);
  const panes = useStore((s) => s.panes);
  const wanted = useStore((s) => s.panel);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const drop = useStore((s) => s.dropActive);
  const home = useStore((s) => s.home);
  const teamsOpen = useStore((s) => s.teamsPage.open);
  const contactsOpen = useStore((s) => s.contactsOpen);
  const trashOpen = useStore((s) => s.trashOpen);
  const covered = home || teamsOpen || contactsOpen || trashOpen;
  const focusRoot = useStore((s) => s.panes[s.focus] ?? s.panes[0]);
  const project = useStore((s) => (focusRoot ? s.projects[focusRoot] : undefined));
  const readOnly = useStore((s) => !!(focusRoot && s.readOnly[focusRoot]));
  // Read-only project: a panel only used for editing gives way to the file list.
  const panel = panelAllowed(wanted, readOnly) ? wanted : "files";

  useEffect(() => { void init(); }, []);

  // Back in Typhiv: a file added by hand to the folder (image…) appears without doing anything.
  useEffect(() => {
    const onFocus = () => refreshTreesOnFocus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Only the preview and the code zoom (pinch, Ctrl + wheel, Ctrl + "+" / "-"): never the whole window.
  useEffect(() => blockPageZoom(window), []);

  // Safety net: the window itself never scrolls (only the editor, the preview and the panels have their own scrolling).
  useEffect(() => {
    const h = (e: Event) => {
      const t = e.target;
      if (t === document || t === document.documentElement || t === document.body) { window.scrollTo(0, 0); return; }
      if (t instanceof HTMLElement && (t.scrollTop || t.scrollLeft)) {
        const cs = getComputedStyle(t);
        if (cs.overflowX !== "auto" && cs.overflowX !== "scroll" && cs.overflowY !== "auto" && cs.overflowY !== "scroll") { t.scrollTop = 0; t.scrollLeft = 0; }
        // No horizontal scrolling (side panels): a text that is too long must never shift the panel.
        else if (t.scrollLeft && (cs.overflowX === "hidden" || cs.overflowX === "clip")) t.scrollLeft = 0;
      }
    };
    window.addEventListener("scroll", h, true);
    return () => window.removeEventListener("scroll", h, true);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const c = combo(e);
      if (!c) return;
      const st = useStore.getState();
      const root = st.panes[st.focus] ?? st.panes[0];
      const act = findAction(c, readOverrides(st.settings.prefs));
      const s = !st.modal && (!act || LATE_ACTIONS.has(act.id)) ? allSnippets(root).find((x) => x.shortcut && x.shortcut === c) : undefined;
      if (s) { e.preventDefault(); insertSnippet(s); }
      else if (act) { e.preventDefault(); runAction(act.id); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!ready) return null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <Banners />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ActivityBar />
        {sidebarOpen && !covered && (project || panel === "snippets") && (
          <SidePanel>
            <div className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-dim">
              {TITLES[panel]}{project && panes.length > 1 && <span className="ml-1 normal-case">· {project.name}</span>}
            </div>
            {/* pt-1: leaves room for the focus outline (3 px) of a field placed at the very top, otherwise it is cut. */}
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden pt-1">
              <LocalBoundary label={`panneau ${panel}`} resetKey={panel + "|" + (focusRoot ?? "")}>
              {project ? (
                panel === "files" ? <FilesPanel project={project} /> :
                panel === "search" ? <SearchPanel project={project} /> :
                panel === "git" ? <GitPanel project={project} /> :
                panel === "outline" ? <OutlinePanel project={project} /> :
                panel === "share" ? <SharePanel project={project} /> :
                panel === "format" ? <FormatPanel project={project} /> :
                panel === "ai" ? <AiPanel project={project} /> :
                panel === "symbols" ? <SymbolsPanel project={project} /> :
                panel === "refs" ? <RefsPanel project={project} /> :
                panel === "comments" ? <CommentsPanel project={project} /> :
                panel === "spell" ? <SpellPanel project={project} /> :
                <SnippetsPanel />
              ) : panel === "snippets" ? <SnippetsPanel /> : (
                <div className="space-y-2 px-3 text-dim">
                  <p>Aucun projet ouvert.</p>
                  <button className="text-acc hover:underline" onClick={() => void pickAndOpenProject()}>Ouvrir un dossier…</button>
                </div>
              )}
              </LocalBoundary>
            </div>
          </SidePanel>
        )}
        <main className={cx("relative flex min-h-0 min-w-0 flex-1 overflow-hidden", drop && "ring-2 ring-inset ring-acc")}>
          {/* The start view covers the folders without closing them: their editor and preview stay as they are. */}
          <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden" ref={(el) => { if (el) { if (covered) el.setAttribute("inert", ""); else el.removeAttribute("inert"); } }}>
            <Suspense fallback={null}>{panes.map((r, i) => <LocalBoundary key={r} label="dossier ouvert"><Pane index={i} root={r} /></LocalBoundary>)}</Suspense>
          </div>
          {(panes.length === 0 || home) && <div className="absolute inset-0 z-10 flex bg-bg"><Welcome /></div>}
          {teamsOpen && <div className="absolute inset-0 z-20 flex bg-bg"><LocalBoundary label="équipes" onClose={closePages}><Suspense fallback={null}><TeamsPage /></Suspense></LocalBoundary></div>}
          {trashOpen && <div className="absolute inset-0 z-20 flex bg-bg"><LocalBoundary label="corbeille" onClose={closePages}><Suspense fallback={null}><TrashPage /></Suspense></LocalBoundary></div>}
          {contactsOpen && <div className="absolute inset-0 z-20 flex bg-bg"><LocalBoundary label="contacts" onClose={closePages}><Suspense fallback={null}><ContactsPage /></Suspense></LocalBoundary></div>}
          {drop && (covered || !panes.length
            ? <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-bg/85" data-testid="drop-home">
                <div className="rounded-xl border-2 border-dashed border-acc px-10 py-8 text-center">
                  <div className="text-lg font-medium">Déposez votre document ici</div>
                  <div className="mt-1 text-[13px] text-dim">Word, PowerPoint, Excel, PDF ou LaTeX : Typhiv le convertit. Un dossier ou un fichier .typ : il s'ouvre.</div>
                </div>
              </div>
            : <div className="pointer-events-none absolute inset-0 grid place-items-center bg-acc/10 text-lg">Déposez pour importer dans le dossier sélectionné</div>)}
        </main>
      </div>
      <ProblemsPanel />
      <StatusBar />
      <Toasts />
      <GitActivity />
      <LocalBoundary label="fenêtre" onClose={dismissModal}><Modals /></LocalBoundary>
      <SpellMenu />
      <LocalBoundary label="rendu proposé" onClose={() => useStore.setState({ proposalPeek: null })}><ProposalPeek /></LocalBoundary>
      <AiMenu />
      <NoticesPanel />
      <Suspense fallback={null}><Tour /></Suspense>
      <CommandPalette />
      <QuickOpen />
      <LocalBoundary label="présentation" onClose={() => useStore.setState({ presenting: false })}><Suspense fallback={null}><Presentation /></Suspense></LocalBoundary>
    </div>
  );
}
