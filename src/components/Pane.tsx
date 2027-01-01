// One work area: tabs, code, preview, and the buttons above them (views, Present, Export).
import { useEffect, useRef, useState } from "react";
import {
  closeFolder, copyToEdit, moveProject, renameBlocked, renameProject, revealFolder, closeAllTabs, closeTab, loadClaims, isMyClaim, claimWho, toggleClaim, compileTarget, duplicateProject, finishTemplateEdit, shareTemplateEdit, dropTemplateEdit, templateNotShared, toggleTemplateFlag, updateTemplate, exportDoc, startMerge, exportWeb, exportAgain, openSecondWindow, toggleFollow, followsPref, openProjectAt, pickAndOpenProject, setActive,
  setCompileMode, setPref, setView, importDocument,
} from "../actions";
import { currentLang, t } from "../i18n";
import { clampPreviewPct, pctFromPointer, PREVIEW_DEFAULT } from "../lib/split";
import { basename } from "../lib/tree";
import { exportLabel, lastExport, looksLikeSlides } from "../lib/export-memory";
import { shortcutOf } from "../lib/keymap";
import { isDirty, useStore, type Project } from "../store";
import { ConflictView } from "./ConflictView";
import { Editor } from "./Editor";
import { MarkdownView } from "./MarkdownView";
import { FileViewer } from "./FileViewer";
import { OfficeFile } from "./OfficeFile";
import { officeApp } from "../lib/office-files";
import { Preview } from "./Preview";
import { Btn, Seg, UnsavedDot, cx } from "./ui";

export function Pane({ index, root }: { index: number; root: string }) {
  const project = useStore((s) => s.projects[root]);
  const follow = useStore((s) => followsPref(s.settings.prefs));
  const panes = useStore((s) => s.panes);
  const projects = useStore((s) => s.projects);
  const focus = useStore((s) => s.focus);
  const [pdfMenu, setPdfMenu] = useState(false);
  const last = useStore((s) => lastExport(s.settings.prefs, root));
  const shownPages = useStore((s) => s.projects[root]?.compile.pages);
  const slides = looksLikeSlides(shownPages ?? []);
  const [dirMenu, setDirMenu] = useState(false);
  const signedIn = useStore((s) => !!s.user);
  const tplName = useStore((s) => s.templateOf[root]);
  const templateEdit = useStore((s) => s.templateEdit[root]);
  const teams = useStore((s) => s.teams), teamTemplates = useStore((s) => s.teamTemplates);
  const [notShared, setNotShared] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    setNotShared(false);
    if (!tplName) return;
    let alive = true;
    void templateNotShared(root, tplName).then((x) => { if (alive) setNotShared(x); });
    return () => { alive = false; };
  }, [root, tplName, teams, teamTemplates]);
  const claims = useStore((s) => s.claims[root]);
  const readOnly = useStore((s) => s.readOnly[root]);
  const bannerHiddenFor = useStore((s) => s.settings.prefs["templateBannerHidden"]);
  const bannerHidden = Array.isArray(bannerHiddenFor) && bannerHiddenFor.includes(root);
  const setBanner = (hide: boolean) => {
    const list = (Array.isArray(bannerHiddenFor) ? bannerHiddenFor : []).filter((r) => r !== root);
    void setPref("templateBannerHidden", hide ? [...list, root] : list);
  };
  const savedPct = useStore((s) => s.settings.prefs["previewPct"]);
  const rowRef = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<number | null>(null);
  const pct = live ?? clampPreviewPct(savedPct);
  const noRename = useStore((s) => renameBlocked(s, root));
  const livePct = useRef<number | null>(null);
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const box = rowRef.current?.getBoundingClientRect();
    if (!box) return;
    const move = (ev: MouseEvent) => { const v = pctFromPointer(ev.clientX, box.left, box.width); livePct.current = v; setLive(v); };
    const up = () => {
      stopDrag.current?.();
      const v = livePct.current;
      livePct.current = null;
      if (v !== null) void setPref("previewPct", v).finally(() => setLive(null));
    };
    stopDrag.current = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); document.body.style.userSelect = ""; document.body.style.cursor = ""; stopDrag.current = null; };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  if (!project) return null;
  const split = panes.length > 1;
  const target = compileTarget(project);
  const active = project.active;
  const kind = active ? project.tree.find((e) => e.path === active)?.kind : undefined;
  const isText = active !== null && project.buffers[active] !== undefined;
  const view = project.view;

  return (
    <div className={cx("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-r border-line border-t-2", split && focus === index ? "border-t-acc" : "border-t-transparent")}
      onMouseDown={() => useStore.setState({ focus: index })}>
      <header className="relative flex flex-wrap items-center gap-2 border-b border-line bg-pane px-2 py-1.5">
        {split ? (
          <select value={root} onChange={(e) => e.target.value === "__open" ? void pickAndOpenProject(index) : void openProjectAt(e.target.value, index)} className="max-w-[20rem] px-1 py-1 text-[13px] font-semibold text-acc">
            {Object.keys(projects).map((r) => <option key={r} value={r}>{projects[r].name}</option>)}
            <option value="__open">Ouvrir un autre dossier…</option>
          </select>
        ) : (
          <span className="flex min-w-0 max-w-[24rem] items-center gap-1.5 rounded-md border border-acc/40 bg-acc/10 px-2 py-0.5 text-[14px] font-semibold text-acc"
            title={t("Projet ouvert : {name}\n{root}", { name: project.name, root })}>
            <span aria-hidden>📁</span>
            <span className="truncate" data-no-i18n>{project.name}</span>
          </span>
        )}
        <Seg value={project.compileMode} onChange={(m) => setCompileMode(root, m)} options={[
          ["main", "Fichier principal", `Compile ${project.main ?? "(aucun)"} et tout ce qu'il inclut`],
          ["current", "Fichier ouvert", "Compile uniquement l'onglet actif"],
        ]} />
        <span className="font-mono text-[11px] text-dim" title="Fichier compilé">→ {target ?? "aucun fichier"}</span>
        <div className="ml-auto flex items-center gap-2">
          <Seg value={view} onChange={(v) => setView(root, v)} options={[["both", "Les deux"], ["code", "Code"], ["preview", "Aperçu"]]} />
          <Btn title="Plein écran (F5). Ensuite, la touche P ouvre l'écran du présentateur, avec vos notes et le temps." onClick={() => useStore.setState({ presenting: true })}>▶ Présenter</Btn>
          <Btn aria-pressed={follow} kind={follow ? "primary" : "plain"}
            title={follow ? "Activé : l'aperçu suit ce que vous écrivez. Cliquer pour le laisser fixe." : "Cliquer : l'aperçu va à l'endroit du curseur (ou de la sélection) puis suit ce que vous écrivez. Ctrl+J : y aller une seule fois."}
            onClick={() => void toggleFollow(root)}>⇢ Aperçu</Btn>
          <Btn title="Ouvrir l'aperçu dans une fenêtre séparée (pour un deuxième écran). Il suit chaque compilation." aria-label={t("Aperçu dans une fenêtre séparée")}
            onClick={() => void openSecondWindow("preview", root)}>⧉</Btn>
          <div className="relative">
            <Btn kind="primary" onClick={() => setPdfMenu(!pdfMenu)}>⬇ Exporter</Btn>
            {pdfMenu && (
              <div className="absolute right-0 top-8 z-20 w-72 rounded border border-line bg-raise p-1 shadow-xl" onMouseLeave={() => setPdfMenu(false)}>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Avant d'envoyer : erreurs, choses à faire, surlignages, figures sans légende, langues vides"
                  onClick={() => { setPdfMenu(false); useStore.setState({ modal: { type: "ready", root } }); }}>✓ Prêt à rendre ? Vérifier avant d'envoyer…</button>
                <div className="my-1 border-t border-line" />
                {last && <button className="w-full truncate rounded px-2 py-1.5 text-left font-medium hover:bg-line" title={last.dest} data-testid="export-again"
                  onClick={() => { setPdfMenu(false); void exportAgain(root); }}>↻ {t("Comme la dernière fois : {what}", { what: exportLabel(last) })}</button>}
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setPdfMenu(false); void exportDoc(root, "pdf", "ask"); }}>PDF — enregistrer sous…</button>
                {!readOnly && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setPdfMenu(false); void exportDoc(root, "pdf", "build"); }}>PDF — dossier build/ du projet</button>}
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Norme d'archivage PDF/A-2b, parfois exigée pour un travail de diplôme ou une administration. Même rendu que le PDF normal."
                  onClick={() => { setPdfMenu(false); void exportDoc(root, "pdfa", "ask"); }}>PDF/A (archivage) — enregistrer sous…</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" data-testid="export-access" title="Lisible par un lecteur d'écran (norme PDF/UA). Typhiv vérifie ce qui manque, comme la description des images"
                  onClick={() => { setPdfMenu(false); useStore.setState({ modal: { type: "access", root } }); }}>PDF accessible (PDF/UA)…</button>
                {!readOnly && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" data-testid="export-merge" title="Attestations, bulletins, invitations… : un PDF par ligne d'un tableau Excel ou CSV"
                  onClick={() => { setPdfMenu(false); void startMerge(root); }}>Un PDF par personne (publipostage)…</button>}
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setPdfMenu(false); void exportDoc(root, "png", "ask"); }}>Images PNG (une par page)…</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setPdfMenu(false); void exportDoc(root, "svg", "ask"); }}>Images SVG (une par page)…</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" data-testid="export-office" title="Convertit le document en fichier PowerPoint, Word ou Excel, à continuer dans Office"
                  onClick={() => { setPdfMenu(false); useStore.setState({ modal: { type: "export-office", root } }); }}>PowerPoint, Word ou Excel…</button>
                {slides && <>
                  <div className="my-1 border-t border-line" />
                  <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" data-testid="export-handout" title="À imprimer pour le public : chaque diapositive une seule fois (sa dernière étape), deux par feuille A4"
                    onClick={() => { setPdfMenu(false); void exportDoc(root, "handout", "ask"); }}>Polycopié des diapositives (PDF)…</button>
                  <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Trois diapositives par feuille A4, avec les notes du présentateur à côté"
                    onClick={() => { setPdfMenu(false); void exportDoc(root, "handout-notes", "ask"); }}>Polycopié avec les notes (PDF)…</button>
                  <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" data-testid="export-web" title="Un dossier à ouvrir par double-clic dans un navigateur, sans internet ni installation, avec les vidéos (clé USB, autre ordinateur)"
                    onClick={() => { setPdfMenu(false); void exportWeb(root); }}>Présentation web (dossier)…</button>
                </>}
              </div>
            )}
          </div>
          {!readOnly && <Btn title="Zip, polices, fichiers inutilisés, images lourdes" onClick={() => useStore.setState({ modal: { type: "tools", root } })}>Outils</Btn>}
          <div className="relative">
            <Btn title="Changer ou fermer le dossier" onClick={() => setDirMenu(!dirMenu)}>Dossier ▾</Btn>
            {dirMenu && (
              <div className="absolute right-0 top-8 z-20 w-60 rounded border border-line bg-raise p-1 shadow-xl" onMouseLeave={() => setDirMenu(false)}>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); void pickAndOpenProject(index); }}>Ouvrir un autre dossier…</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); useStore.setState({ modal: { type: "welcome-new" } }); }}>Nouveau projet…</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Convertir un fichier Word, PowerPoint, Excel, PDF ou LaTeX en projet Typst" onClick={() => { setDirMenu(false); void importDocument(); }}>Importer un document…</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); useStore.setState({ modal: { type: "clone" } }); }}>Cloner depuis GitHub… <span className="text-dim" data-no-i18n>{shortcutOf("clone", useStore.getState().settings.prefs)}</span></button>
                <div className="my-1 border-t border-line" />
                {!templateEdit && <>
                {!noRename && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Change le nom du dossier sur l'ordinateur et, si vous le voulez, du projet sur GitHub" onClick={() => { setDirMenu(false); void renameProject(root); }}>Renommer le projet…</button>}
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Le range ailleurs sur l'ordinateur ; rien ne change sur GitHub" onClick={() => { setDirMenu(false); void moveProject(root); }}>Déplacer le dossier…</button>
                </>}
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Montre ce dossier dans l'Explorateur de fichiers" onClick={() => { setDirMenu(false); void revealFolder(root); }}>Ouvrir l'emplacement du dossier</button>
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); useStore.setState({ modal: { type: "git-manage" } }); }}>Gérer Git et GitHub…</button>
                {readOnly
                  ? <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); void copyToEdit(root); }}>Faire ma copie modifiable…</button>
                  : <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); void duplicateProject(root); }}>Dupliquer ce projet…</button>}
                {!readOnly && signedIn && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); useStore.setState({ modal: { type: "ask-review", root, file: null } }); }}>Demander une relecture…</button>}
                {!readOnly && signedIn && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" title="Logo, bibliographie, couleurs… gardés à un seul endroit pour toute l'équipe" onClick={() => { setDirMenu(false); useStore.setState({ modal: { type: "commons", root } }); }}>Fichiers communs de l'équipe…</button>}
                {tplName && !readOnly && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); void updateTemplate(root); }}>Mettre à jour le modèle</button>}
                {tplName && bannerHidden && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); setBanner(false); }}>Afficher le bandeau du modèle</button>}
                {!readOnly && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); void toggleTemplateFlag(root); }}>{tplName ? "Ce projet n'est plus un modèle" : "Ce projet est un modèle…"}</button>}
                <div className="my-1 border-t border-line" />
                <button className="w-full rounded px-2 py-1.5 text-left hover:bg-line" onClick={() => { setDirMenu(false); void closeFolder(index); }}>Fermer ce dossier</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {readOnly && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-acc/10 px-3 py-1.5 text-[12px]" role="status" data-testid="read-only-bar">
          <span><b>👁 Lecture seule.</b> Sur GitHub, vous pouvez lire ce projet mais pas le modifier. Vous pouvez parcourir les fichiers, compiler et exporter le PDF.</span>
          <Btn className="ml-auto" title="Crée une copie à vous, sans lien avec le projet d'origine, que vous pouvez modifier" onClick={() => void copyToEdit(root)}>Faire ma copie modifiable…</Btn>
        </div>
      )}
      {templateEdit?.team && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-warn/15 px-3 py-1.5 text-[12px]" role="status" data-testid="team-template-edit">
          <span>✏️ Vous modifiez le modèle d'équipe « <b data-no-i18n>{templateEdit.name}</b> ». L'équipe garde l'ancien tant que vous n'avez pas cliqué sur « Enregistrer pour l'équipe ».</span>
          <Btn kind="primary" disabled={sending} onClick={() => { setSending(true); void shareTemplateEdit(root).finally(() => setSending(false)); }}>{sending ? "Envoi…" : "Enregistrer pour l'équipe"}</Btn>
          <Btn kind="ghost" disabled={sending} onClick={() => void dropTemplateEdit(root)}>Abandonner</Btn>
        </div>
      )}
      {templateEdit && !templateEdit.team && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-warn/15 px-3 py-1.5 text-[12px]" role="status">
          <span>✏️ Vous modifiez le modèle « <b data-no-i18n>{templateEdit.name}</b> ». Ce que vous enregistrez ici change le modèle (les projets déjà créés avec lui ne bougent pas).</span>
          <Btn kind="primary" title="Enregistre les fichiers puis referme le modèle" onClick={() => void finishTemplateEdit(root)}>Enregistrer</Btn>
        </div>
      )}
      {tplName && notShared && !readOnly && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-warn/15 px-3 py-1.5 text-[12px]" role="status" data-testid="template-not-shared">
          <span>📐 Ce dossier est marqué comme modèle « <b data-no-i18n>{tplName}</b> », mais il n'est pas dans les modèles de l'équipe : vos collègues ne le voient pas.</span>
          <Btn kind="primary" onClick={() => useStore.setState({ modal: { type: "save-template", root, mark: true } })}>Partager avec l'équipe</Btn>
          <Btn kind="ghost" onClick={() => void toggleTemplateFlag(root)}>Ne plus le marquer</Btn>
        </div>
      )}
      {tplName && !notShared && !bannerHidden && !readOnly && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-acc/10 px-3 py-1.5 text-[12px]">
          <span>📐 Ce dossier est le modèle « <b data-no-i18n>{tplName}</b> ».</span>
          <Btn title="Remplace le modèle enregistré par l'état actuel de ce dossier" onClick={() => void updateTemplate(root)}>Mettre à jour le modèle</Btn>
          <Btn title="Crée une copie indépendante pour travailler dessus" onClick={() => void duplicateProject(root)}>Créer un projet à partir de celui-ci</Btn>
          <button className="ml-auto rounded px-1.5 py-0.5 text-dim hover:bg-raise hover:text-fg" title="Masquer ce bandeau pour ce dossier (il reste accessible dans le menu « Dossier »)" aria-label="Fermer le bandeau" onClick={() => setBanner(true)}>✕</button>
        </div>
      )}
      {project.conflict ? <ConflictView project={project} /> : (
        <div ref={rowRef} className={cx("flex min-h-0 flex-1 overflow-hidden", split ? "flex-col" : "flex-row")}>
          {view !== "preview" && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-r border-line">
              {(() => {
                const c = active ? claims?.[active] : undefined;
                if (!c || isMyClaim(c) || readOnly) return null;
                return (
                  <div role="alert" data-testid="claim-bar" className="flex flex-wrap items-center gap-2 border-b-2 border-bad bg-bad/15 px-3 py-1.5 text-[12px] font-medium text-bad">
                    <span>{`✋ ${claimWho(c)} travaille sur ce fichier depuis le ${new Date(c.since).toLocaleDateString(currentLang())}. Parlez-lui avant de le modifier : vos changements risquent de se chevaucher.`}</span>
                    <button className="ml-auto rounded border border-bad/60 px-2 py-0.5 hover:bg-bad/20" title="Relit les réservations en ligne" onClick={() => void loadClaims(root)}>↻ Vérifier</button>
                    <button className="rounded border border-bad/60 px-2 py-0.5 hover:bg-bad/20" title="Réserver ce fichier à votre nom (vos collègues seront prévenus)" onClick={() => void toggleClaim(root, active!)}>Prendre la main</button>
                  </div>
                );
              })()}
              <Tabs project={project} />
              <div className={cx("relative min-h-0 flex-1 overflow-hidden",)}>
                {active && isText && <Editor key={readOnly ? root + " (lecture seule)" : root} root={root} path={active} />}
                {active && !isText && officeApp(active) && <OfficeFile root={root} path={active} />}
                {active && !isText && (kind === "image" || kind === "pdf") && <FileViewer root={root} path={active} kind={kind} />}
                {!active && <div className="grid h-full place-items-center text-dim">Ouvrez un fichier dans la liste de gauche.</div>}
              </div>
            </div>
          )}
          {view === "both" && !split && (
            <div role="separator" aria-orientation="vertical" title="Glisser pour agrandir ou réduire la zone de code (double-clic : rétablir)"
              className="group relative z-10 -mx-[3px] w-[7px] shrink-0 cursor-col-resize" onMouseDown={startResize} onDoubleClick={() => void setPref("previewPct", PREVIEW_DEFAULT)}>
              <div className="mx-auto h-full w-px bg-line transition-colors group-hover:w-[3px] group-hover:bg-acc" />
            </div>
          )}
          {view !== "code" && <div data-tour="preview" className={cx("flex min-h-0 min-w-0 flex-col overflow-hidden", view === "both" && !split ? "shrink-0" : "flex-1")} style={view === "both" && !split ? { width: `${pct}%` } : undefined}>{active && /\.(md|markdown)$/i.test(active) && isText ? <MarkdownView root={root} path={active} /> : <Preview root={root} project={project} />}</div>}
        </div>
      )}
    </div>
  );
}

function Tabs({ project }: { project: Project }) {
  return (
    <div className="flex border-b border-line bg-pane">
    <div className="flex min-w-0 flex-1 overflow-x-auto">
      {project.tabs.map((f) => (
        <div key={f} className={cx("flex items-center whitespace-nowrap border-r border-line", project.active === f ? "border-t-2 border-t-acc bg-bg" : "text-dim")}>
          <button title={f} onClick={() => setActive(project.root, f)} className="py-1.5 pl-3 pr-1 font-mono text-[12px]">
            {basename(f)}{isDirty(project, f) && <>{" "}<UnsavedDot /></>}
          </button>
          <button aria-label={`Fermer ${f}`} className="px-1.5 text-dim hover:text-fg" onClick={() => void closeTab(project.root, f)}>×</button>
        </div>
      ))}
    </div>
    {project.tabs.length > 1 && <button className="shrink-0 border-l border-line px-2.5 text-[11px] text-dim hover:bg-raise hover:text-fg" data-testid="close-all" title="Ferme tous les fichiers ouverts, après les avoir enregistrés" onClick={() => void closeAllTabs(project.root)}>Tout fermer</button>}
    </div>
  );
}
