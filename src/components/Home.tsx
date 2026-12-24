// Page d'accueil : les projets en couvertures dès l'ouverture, une seule barre en haut, le reste (équipes, modèles, compte) dessous.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  deleteProject, forgetProject, githubLogout, movePinnedFolder, moveProject, openProjectAt, pickAndOpenProject, pinPickedFolder, refreshRecent, renameBlocked, renameProject,
  revealFolder, saveSettingsPatch, setPref, togglePinFolder,
} from "../actions";
import { api, type TemplateInfo } from "../api";
import { colorOf, COLORS_PREF, homeProjects, nameOf, searchProjects, SHOWN, VIEW_PREF, whenLabel, withColor, type HomeProject } from "../lib/covers";
import { pinnedFolders } from "../lib/pinned";
import { onTemplatesChanged } from "../lib/template-watch";
import { useStore } from "../store";
import { AccountSelect } from "./AccountSelect";
import { ColorPicker, Cover, useCards } from "./Cover";
import { progressText } from "./TeamWork";
import { PinnedSection } from "./PinnedMenu";
import { TeamSections } from "./TeamSection";
import { MineTemplates, OfficialTemplates, Section } from "./TemplateBrowser";
import { Avatar, Btn, cx, Icon, ICONS } from "./ui";

/** Compte GitHub, en haut à droite : sa photo ; un clic ouvre une petite fenêtre (nom, état, choix du compte, déconnexion).
 *  La session reste enregistrée sur cet ordinateur jusqu'à la déconnexion. */
export function AccountBadge() {
  const user = useStore((s) => s.user);
  const online = useStore((s) => s.online);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const dot = <span aria-hidden className={cx("absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg)]", user ? (online ? "bg-emerald-500" : "bg-amber-500") : "bg-zinc-400")} />;
  return (
    <div className="relative" data-testid="welcome-github">
      <button aria-label="Compte GitHub" title="Compte GitHub" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-line bg-pane hover:border-acc">
        {user ? <Avatar size={30} src={user.avatar_url} name={user.name} /> : <Icon d={GITHUB} size={18} />}
        {dot}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onMouseDown={() => setOpen(false)} />
          <div role="dialog" aria-label="Compte GitHub" className="absolute right-0 top-full z-[71] mt-2 w-72 rounded-xl border border-line bg-pane p-4 shadow-xl" data-testid="account-card">
            {user ? (
              <>
                <div className="flex items-center gap-3">
                  <Avatar size={44} src={user.avatar_url} name={user.name} />
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-semibold" data-no-i18n>{user.name}</div>
                    <div className="truncate text-[12px] text-dim" data-no-i18n>@{user.login}</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2 text-[12px]">
                  <span className={cx("h-2 w-2 rounded-full", online ? "bg-emerald-500" : "bg-amber-500")} />
                  <span>{online ? "Connecté à GitHub" : "Hors ligne"}</span>
                </div>
                <div className="mt-3 border-t border-line pt-3"><AccountSelect /></div>
                <div className="mt-3 flex justify-end">
                  <Btn kind="ghost" title="Efface ce compte de cet ordinateur (les autres comptes restent connectés)" onClick={() => { setOpen(false); void githubLogout(user.login); }}>Déconnexion</Btn>
                </div>
              </>
            ) : (
              <>
                <p className="text-[12px] text-dim">GitHub sert à sauvegarder vos projets en ligne et à travailler à plusieurs. Ce n'est pas obligatoire.</p>
                <Btn kind="primary" className="mt-3 w-full" onClick={() => { setOpen(false); useStore.setState({ modal: { type: "login" } }); }}>Se connecter à GitHub</Btn>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
const GITHUB = "M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7.9.7 1.9V21c0 .3.2.6.7.5A10 10 0 0 0 12 2z";

interface MenuState { x: number; y: number; p: HomeProject }
const ITEM = "flex w-full items-center rounded px-2 py-1.5 text-left hover:bg-raise";

/** Petit menu d'un projet (bouton ⋯ ou clic droit). */
function ProjectMenu({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const { root, label, pinned } = menu.p;
  const prefs = useStore((s) => s.settings.prefs);
  const teams = useStore((s) => s.teams);
  const readOnly = useStore((s) => s.readOnly);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const order = pinnedFolders(prefs);
  const at = order.findIndex((x) => x === root);
  const act = (f: () => unknown) => () => { onClose(); void f(); };
  const item = (text: string, f: () => unknown, title?: string) => <button role="menuitem" className={ITEM} title={title} onClick={act(f)}>{text}</button>;
  return (
    <div className="fixed inset-0 z-[80]" onMouseDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }}>
      <div ref={box} role="menu" className="absolute w-64 rounded-lg border border-line bg-pane p-1 shadow-xl" onMouseDown={(e) => e.stopPropagation()}
        style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 268)), top: Math.max(8, Math.min(menu.y, window.innerHeight - 350)) }}>
        <div className="truncate px-2 pt-1 text-[12px] font-medium" data-no-i18n>{label}</div>
        <div className="truncate px-2 pb-1 font-mono text-[10px] text-dim" title={root} data-no-i18n>{root}</div>
        <div className="px-2 py-1.5"><ColorPicker value={colorOf(prefs, root)} onChange={(n) => void setPref(COLORS_PREF, withColor(prefs, root, n))} /></div>
        {item("Ouvrir", () => openProjectAt(root))}
        {item(pinned ? "Désépingler" : "Épingler en premier", () => togglePinFolder(root), pinned ? "Le dossier reste dans les récents" : "Ce projet reste toujours en tête de l'accueil")}
        {pinned && at > 0 && item("Avancer d'une place", () => movePinnedFolder(root, -1))}
        {pinned && at >= 0 && at < order.length - 1 && item("Reculer d'une place", () => movePinnedFolder(root, 1))}
        {!renameBlocked({ teams, readOnly }, root) && item("Renommer…", () => renameProject(root), "Sur l'ordinateur, et sur GitHub si vous le voulez")}
        {item("Déplacer le dossier…", () => moveProject(root), "Déplacer le dossier ailleurs sur l'ordinateur")}
        {item("Montrer dans l'Explorateur", () => revealFolder(root))}
        {item("Retirer de l'accueil", () => forgetProject(root), "Le dossier n'est pas supprimé")}
        <div className="my-1 border-t border-line" />
        <button role="menuitem" className={cx(ITEM, "text-bad")} title="Tout le dossier part à la corbeille de l'ordinateur, après avoir recopié son nom" onClick={act(() => deleteProject(root))}>Supprimer le dossier…</button>
      </div>
    </div>
  );
}

/** Couvertures et dates, relues à l'ouverture de l'accueil, quand un projet se ferme et au retour dans Typhiv. */


function Projects({ q }: { q: string }) {
  const recent = useStore((s) => s.settings.recent_projects);
  const prefs = useStore((s) => s.settings.prefs);
  const asList = prefs[VIEW_PREF] === "list";
  const [all, setAll] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const projects = useMemo(() => homeProjects(recent, pinnedFolders(prefs)), [recent, prefs]);
  const found = searchProjects(projects, q);
  const shown = all || q.trim() ? found : found.slice(0, SHOWN);
  const cards = useCards(shown.map((p) => p.root));
  if (!projects.length) {
    return (
      <div className="rounded-lg border border-dashed border-line px-6 py-12 text-center" data-testid="home-empty">
        <div className="text-[15px] font-medium">Votre premier document</div>
        <p className="mx-auto mt-1 max-w-sm text-dim">Créez un projet ou ouvrez un dossier : il apparaîtra ici avec sa première page.</p>
        <Btn kind="primary" className="mt-4 px-4 py-2" onClick={() => useStore.setState({ modal: { type: "welcome-new" } })}>Nouveau projet</Btn>
      </div>
    );
  }
  if (!found.length) return <div className="py-10 text-center text-dim">Aucun projet ne correspond à cette recherche.</div>;
  const open = (e: React.MouseEvent, p: HomeProject) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, p }); };
  const more = (p: HomeProject, className: string) => (
    <button aria-label="Plus d'actions" aria-haspopup="menu" title="Renommer, déplacer, épingler, couleur…" className={cx("rounded px-1.5 text-[15px] leading-6 text-dim hover:bg-line hover:text-fg", className)} onClick={(e) => open(e, p)}>⋯</button>
  );
  const stepsOf = (root: string) => { const c = cards[root]?.progress; return c ? progressText(c) : ""; };
  const pin = <span title="Épinglé" aria-label="Épinglé" className="text-[11px]">📌</span>;
  return (
    <>
      {asList ? (
        <div className="rounded-lg border border-line bg-pane p-1" data-testid="home-list">
          {shown.map((p) => (
            <div key={p.root} className="group flex items-center gap-2 rounded pr-1 hover:bg-raise" onContextMenu={(e) => open(e, p)}>
              <button onClick={() => void openProjectAt(p.root)} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-1.5 text-left" title={p.root}>
                <Cover color={colorOf(prefs, p.root)} name="" className="cover-chip" />
                <span className="truncate font-medium" data-no-i18n>{p.label}</span>
                {p.pinned && pin}
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-dim" data-no-i18n>{p.root}</span>
                <span className="shrink-0 text-[12px] text-dim" data-no-i18n>{[stepsOf(p.root), whenLabel(cards[p.root]?.modified ?? 0)].filter(Boolean).join(" · ")}</span>
              </button>
              {more(p, "")}
            </div>
          ))}
        </div>
      ) : (
        <div className="cover-grid" data-testid="home-covers">
          {shown.map((p) => (
            <div key={p.root} className="group relative" onContextMenu={(e) => open(e, p)}>
              <button onClick={() => void openProjectAt(p.root)} className="block w-full rounded-lg text-left" title={p.root}>
                <Cover color={colorOf(prefs, p.root)} name={nameOf(p.root)} image={cards[p.root]?.cover} progress={cards[p.root]?.progress} />
                <span className="mt-2 flex items-center gap-1 pr-7">
                  <span className="truncate text-[13px] font-medium" data-no-i18n>{p.label}</span>{p.pinned && pin}
                </span>
                <span className="block h-4 truncate text-[11px] leading-4 text-dim group-hover:invisible group-focus-within:invisible" data-no-i18n>{[whenLabel(cards[p.root]?.modified ?? 0), stepsOf(p.root)].filter(Boolean).join(" · ")}</span>
              </button>
              <QuickActions p={p} />
              {more(p, "absolute bottom-3.5 right-0")}
            </div>
          ))}
        </div>
      )}
      {shown.length < found.length && <div className="text-center"><Btn kind="ghost" onClick={() => setAll(true)}>{`Tout afficher (${found.length})`}</Btn></div>}
      {menu && <ProjectMenu menu={menu} onClose={() => setMenu(null)} />}
    </>
  );
}

/** Petits boutons sous la couverture, au survol : épingler, renommer, déplacer, retirer de l'accueil (le dossier reste). */
function QuickActions({ p }: { p: HomeProject }) {
  const teams = useStore((s) => s.teams);
  const readOnly = useStore((s) => s.readOnly);
  const b = (label: string, glyph: string, f: () => unknown) => (
    <button aria-label={label} title={label} onClick={() => void f()} className="rounded px-1.5 text-[13px] leading-4 text-dim hover:bg-line hover:text-fg">{glyph}</button>
  );
  return (
    <div className="absolute bottom-0 left-0 hidden h-4 items-center gap-0.5 group-hover:flex group-focus-within:flex" data-testid="quick-actions">
      {b(p.pinned ? "Désépingler" : "Épingler en premier", "📌", () => togglePinFolder(p.root))}
      {!renameBlocked({ teams, readOnly }, p.root) && b("Renommer…", "✎", () => renameProject(p.root))}
      {b("Déplacer le dossier…", "⇥", () => moveProject(p.root))}
      {b("Retirer de l'accueil", "✕", () => forgetProject(p.root))}
      {b("Supprimer le dossier…", "🗑", () => deleteProject(p.root))}
    </div>
  );
}

/** Actions plus rares, dans un menu à droite de la barre. */
function MoreMenu() {
  const [open, setOpen] = useState(false);
  const recent = useStore((s) => s.settings.recent_projects.length);
  const item = (text: string, f: () => unknown, title?: string) => <button role="menuitem" className={ITEM} title={title} onClick={() => { setOpen(false); void f(); }}>{text}</button>;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  return (
    <div className="relative">
      <Btn className="px-3 py-2" aria-label="Plus d'actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>⋯</Btn>
      {open && (
        <>
          <div className="fixed inset-0 z-[70]" onMouseDown={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 top-full z-[71] mt-1 w-64 rounded-lg border border-line bg-pane p-1 shadow-xl">
            {item("Épingler un dossier…", pinPickedFolder, "Choisir un dossier à garder sous la main")}
            {recent > 0 && item("Vider la liste des récents", () => saveSettingsPatch({ recent_projects: [] }), "Vide la liste ; vos dossiers ne sont pas touchés")}
          </div>
        </>
      )}
    </div>
  );
}

/** Réglage : « Mes projets » replié (false) ou ouvert. */
export const PROJECTS_OPEN = "welcomeProjectsOpen";
const GRID = "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z";
const LIST = "M4 6h16M4 12h16M4 18h16";

export function Welcome() {
  const asList = useStore((s) => s.settings.prefs[VIEW_PREF] === "list");
  const [q, setQ] = useState("");
  // « Mes projets » se replie ; une recherche le rouvre toujours, sinon elle ne montrerait rien.
  const [tpls, setTpls] = useState<TemplateInfo[]>([]);
  const online = useStore((s) => s.online);
  const load = () => api.templateList().then(setTpls).catch(() => {});
  // Un projet supprimé (dans l'Explorateur, par exemple) quitte la liste : à l'ouverture de l'accueil, et au retour dans Typhiv.
  useEffect(() => {
    const look = () => void refreshRecent();
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);
  // Supprimé, renommé ou copié depuis n'importe quelle fenêtre : la liste est relue aussitôt.
  useEffect(() => onTemplatesChanged(() => void load()), []);
  useEffect(() => {
    let alive = true;
    api.templateList().then((l) => alive && setTpls(l)).catch(() => {});
    if (online) void api.templateRefresh().then(() => api.templateList()).then((l) => alive && setTpls(l)).catch(() => {});
    return () => { alive = false; };
  }, [online]);
  const view = (list: boolean, label: string, d: string) => (
    <button aria-label={label} title={label} aria-pressed={asList === list} onClick={() => void setPref(VIEW_PREF, list ? "list" : "covers")} className={cx("rounded p-1.5", asList === list ? "bg-raise text-fg" : "text-dim hover:text-fg")}><Icon d={d} size={16} /></button>
  );
  return (
    <div className="flex-1 overflow-auto px-8 py-6">
      <div className="mx-auto w-full max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-3 text-2xl font-semibold">Typhiv</h1>
          <label className="relative min-w-[200px] flex-1">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dim"><Icon d={ICONS.search} size={16} /></span>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} placeholder="Rechercher un projet" aria-label="Rechercher un projet" className="w-full py-2 pl-9 pr-3" />
          </label>
          <MoreMenu />
          <AccountBadge />
        </div>
        <div className="-mt-3 flex flex-wrap gap-2" data-testid="home-actions">
          <Btn kind="primary" className="px-3.5 py-2" onClick={() => useStore.setState({ modal: { type: "welcome-new" } })}>Nouveau projet</Btn>
          <Btn className="px-3.5 py-2" onClick={() => void pickAndOpenProject()}>Ouvrir un dossier…</Btn>
          <Btn className="px-3.5 py-2" onClick={() => useStore.setState({ modal: { type: "clone" } })}>Cloner depuis GitHub…</Btn>
          <Btn className="px-3.5 py-2" title="Nettoyer, débrancher ou supprimer vos dépôts Git et GitHub, sans ouvrir github.com" onClick={() => useStore.setState({ modal: { type: "git-manage" } })}>Gérer Git et GitHub…</Btn>
        </div>
        {/* Même cadre que « Épinglés », « Équipes » et les modèles ; une recherche l'ouvre toujours. */}
        <Section prefKey={PROJECTS_OPEN} title="Mes projets" forceOpen={!!q.trim()}
          right={<div className="flex items-center">{view(false, "Couvertures", GRID)}{view(true, "Liste", LIST)}</div>}>
          <Projects q={q} />
        </Section>
        <PinnedSection />
        <TeamSections />
        <Section prefKey="welcomeOfficialOpen" title="Modèles officiels">
          <OfficialTemplates tpls={tpls} />
        </Section>
        <Section prefKey="welcomeMineOpen" title="Mes modèles" count={tpls.filter((x) => x.source === "Mes modèles").length}
          right={<button className="text-[11px] text-dim hover:text-fg" title="Renommer, modifier, dupliquer ou supprimer vos modèles personnels" onClick={() => useStore.setState({ modal: { type: "my-templates" } })}>Gérer…</button>}>
          <MineTemplates tpls={tpls} onChanged={() => void load()} />
        </Section>
      </div>
    </div>
  );
}
