import { useMemo, useRef, useState } from "react";
import { imageCode, pathFromActive, togglePinFile, toggleClaim, isMyClaim, claimWho, deleteEntry, importWithDialog, reloadFiles, moveEntry, newFile, newFolder, openFile, renameEntry, setMainFile } from "../actions";
import { editors } from "../lib/bridge";
import { isSpellOff, spellOffList } from "../lib/spell-scope";
import { setSpellOff } from "../spell-actions";
import { buildTree, filterTree, flatten } from "../lib/tree";
import { t } from "../i18n";
import { dirtyPaths, updateProject, useStore, type Project } from "../store";
import { UnsavedDot, cx } from "../components/ui";
import { FileIcon, FolderIcon, ImportGlyph, NewFileGlyph, NewFolderGlyph, ReloadGlyph } from "../components/FileIcons";
import type { ProgressStep } from "../api";
import { ProgressHead, StepDot } from "../components/TeamWork";
import { PINNED_FILES_PREF, isFilePinned, pinnedFiles } from "../lib/pinned";

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button title={label} aria-label={label} onClick={onClick} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-raise text-fg hover:border-acc hover:text-acc">{children}</button>;
}

/** Boutons d'une ligne : ils ne prennent de la place qu'au survol (ou au clavier), pour laisser voir les noms en entier. */
const ACTIONS = "flex w-0 shrink-0 items-center gap-1 overflow-hidden group-hover:w-auto group-focus-within:w-auto";
const ACT = "text-[12px] text-dim hover:text-acc";

const NO_STEPS: ProgressStep[] = [];
const NO_CLAIMS: Record<string, { who: string; since: string }> = {};
export function FilesPanel({ project }: { project: Project }) {
  const root = project.root;
  const drop = useStore((s) => s.dropActive);
  const readOnly = useStore((s) => !!s.readOnly[root]);
  const collapsed = useMemo(() => new Set(project.collapsed), [project.collapsed]);
  const [filter, setFilter] = useState("");
  const filtering = !!filter.trim();
  // Pendant un filtre, tous les dossiers gardés sont ouverts : on voit tout de suite ce qui a été trouvé.
  const rows = useMemo(() => { const tree = buildTree(project.tree); return filtering ? flatten(filterTree(tree, filter), new Set()) : flatten(tree, collapsed); }, [project.tree, collapsed, filter, filtering]);

  // Glisser-déposer « à la souris » (le glisser HTML5 est désactivé par Tauri sous Windows quand le dépôt de fichiers du bureau est actif).
  const [drag, setDrag] = useState<{ path: string; x: number; y: number; over: string | null } | null>(null);
  const press = useRef<{ path: string; x: number; y: number } | null>(null);
  const dropTarget = (x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-dir]");
    return el ? el.dataset.dir ?? "" : null;
  };
  const onDown = (e: React.MouseEvent, path: string) => {
    if (e.button !== 0 || readOnly) return; // lecture seule : rien à déplacer
    press.current = { path, x: e.clientX, y: e.clientY };
    const move = (ev: MouseEvent) => {
      const p = press.current;
      if (!p) return;
      if (!drag && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 6) return;
      setDrag({ path: p.path, x: ev.clientX, y: ev.clientY, over: dropTarget(ev.clientX, ev.clientY) });
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      const p = press.current;
      press.current = null;
      setDrag((d) => {
        if (d && p) { const to = dropTarget(ev.clientX, ev.clientY); if (to !== null) void moveEntry(root, p.path, to); suppressClick.current = true; setTimeout(() => (suppressClick.current = false), 0); }
        return null;
      });
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  const suppressClick = useRef(false);

  const claims = useStore((s) => s.claims[root]) ?? NO_CLAIMS;
  const pinsRaw = useStore((s) => s.settings.prefs[PINNED_FILES_PREF]);
  const pins = useMemo(() => pinnedFiles({ [PINNED_FILES_PREF]: pinsRaw }), [pinsRaw]);
  const steps = useStore((s) => s.progress[root]) ?? NO_STEPS;
  const dirty = dirtyPaths(project);
  const offJoined = useStore((s) => spellOffList(s.settings.prefs, root).join("\n"));
  const spellOff = useMemo(() => offJoined.split("\n").filter(Boolean), [offJoined]);
  const toggleDir = (path: string) =>
    updateProject(root, (p) => ({ selectedDir: p.collapsed.includes(path) ? path : "", collapsed: p.collapsed.includes(path) ? p.collapsed.filter((x) => x !== path) : [...p.collapsed, path] }));

  return (
    <div className="min-h-full pb-4" data-dir="">
      <div className="flex items-center gap-1.5 px-3 pb-2">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrer…" aria-label="Filtrer les fichiers" spellCheck={false} className="h-8 w-0 min-w-0 flex-1 !rounded-lg px-2.5 text-[13px]"
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.stopPropagation(); setFilter(""); }
            const first = e.key === "Enter" && filtering && rows.find((r) => !r.entry.is_dir);
            if (first) void openFile(root, first.entry.path);
          }} />
        {!readOnly && <>
          <IconBtn label="Nouveau fichier à la racine du projet (un autre dossier peut être choisi dans la fenêtre)" onClick={() => void newFile(root, "")}><NewFileGlyph /></IconBtn>
          <IconBtn label="Nouveau dossier à la racine du projet (un autre endroit peut être choisi dans la fenêtre)" onClick={() => void newFolder(root, "")}><NewFolderGlyph /></IconBtn>
          <IconBtn label="Importer des fichiers…" onClick={() => void importWithDialog(root)}><ImportGlyph /></IconBtn>
        </>}
        <IconBtn label="Actualiser : relire le dossier du projet (fichiers ajoutés ou supprimés en dehors de Typhiv)" onClick={() => void reloadFiles(root)}><ReloadGlyph /></IconBtn>
      </div>
      {!readOnly && project.selectedDir && <>
      <div className="px-3 pb-1 text-[11px] text-dim">
        Importer dans : <button title="Revenir à la racine du projet" data-dir="" className={cx("font-mono hover:text-acc", drag?.over === "" ? "rounded bg-acc/20 px-1 text-acc" : "text-fg")} onClick={() => updateProject(root, { selectedDir: "" })}><span data-no-i18n>{project.selectedDir}/ ✕</span></button>
      </div></>}
      {drag && <div className="pointer-events-none fixed z-[90] rounded bg-acc px-2 py-0.5 text-[11px] text-[var(--on-acc)] shadow" style={{ left: drag.x + 12, top: drag.y + 8 }} data-no-i18n>{drag.path.split("/").pop()}{drag.over !== null ? ` → ${drag.over || "racine"}` : ""}</div>}
      {drag && (
        <div className={cx("mx-2 mb-1 rounded border border-dashed px-2 py-1 text-[12px]", drag.over === "" ? "border-acc bg-acc/20 text-acc" : "border-line text-dim")}>↑ Racine du projet (lâcher ici pour sortir du dossier)</div>
      )}
      <ProgressHead root={root} />
      <div role="tree">
        {rows.map(({ entry, name, depth }) => {
          const { path, is_dir: dir } = entry;
          const isMain = path === project.main;
          const active = dir ? project.selectedDir === path : project.active === path;
          const closed = dir && !filtering && collapsed.has(path);
          const claim = dir ? undefined : claims[path];
          const step = dir ? undefined : steps.find((s) => s.path === path);
          const openSteps = () => useStore.setState({ modal: { type: "progress", root, file: path } });
          const spellKey = dir ? path + "/" : path;
          const ownOff = spellOff.includes(spellKey), off = (dir || entry.kind === "typst") && (ownOff || isSpellOff(spellOff, spellKey));
          const pinned = !dir && isFilePinned(pins, root, path);
          const stop = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f(); };
          const spellBtn = !readOnly && (dir || entry.kind === "typst") && (
            <button title={off ? (dir ? "Orthographe désactivée pour ce dossier : cliquer pour la réactiver" : "Orthographe désactivée pour ce fichier : cliquer pour la réactiver") : (dir ? "Ne pas vérifier l'orthographe dans ce dossier" : "Ne pas vérifier l'orthographe de ce fichier")}
              aria-label={off ? "Réactiver l'orthographe" : "Désactiver l'orthographe"} disabled={off && !ownOff}
              className={cx("text-[10px] line-through decoration-2", off ? "text-warn" : "text-dim hover:text-acc")}
              onClick={stop(() => void setSpellOff(root, path, dir))} data-no-i18n>abc</button>
          );
          const pinBtn = !dir && (
            <button title={pinned ? "Épinglé : cliquer pour désépingler" : "Épingler : ce fichier sera sur la page d'accueil"} aria-label={pinned ? "Désépingler" : "Épingler"}
              className={cx("text-[11px]", !pinned && "grayscale hover:grayscale-0")} onClick={stop(() => void togglePinFile(root, path))}>📌</button>
          );
          return (
            <div key={path} role="treeitem" aria-expanded={dir ? !closed : undefined} aria-selected={active} style={{ paddingLeft: 10 + depth * 16 }} data-dir={dir ? path : path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ""}
              onMouseDown={(e) => onDown(e, path)}
              className={cx("group flex h-8 cursor-pointer select-none items-center gap-1.5 pr-2", drag?.over === path && dir ? "bg-acc/25 text-fg outline outline-1 outline-acc" : active ? "bg-acc/10" : "hover:bg-raise/70", (active && !dir) || isMain ? "text-acc" : "text-fg", drag?.path === path && "opacity-40")}
              onClick={() => { if (suppressClick.current) return; if (!dir) void openFile(root, path); else if (!filtering) toggleDir(path); }}
              onDoubleClick={() => { if (!readOnly && !dir) void renameEntry(root, path); }}>
              <span className="w-3 shrink-0 text-center text-[10px] text-dim" data-no-i18n>{dir ? (closed ? "▸" : "▾") : ""}</span>
              {dir ? <FolderIcon open={!closed} /> : <FileIcon kind={entry.kind} />}
              <span className="min-w-0 flex-1 truncate text-[13px]" title={path} data-no-i18n>{name}</span>
              {(dir ? closed && dirty.some((f) => f.startsWith(path + "/")) : dirty.includes(path)) && <UnsavedDot />}
              {step && <StepDot step={step} onClick={openSteps} />}
              {claim && (
                <span title={`${claimWho(claim)} travaille sur ce fichier`} className={cx("max-w-[70px] shrink-0 truncate rounded px-1 text-[10px]", isMyClaim(claim) ? "bg-acc/20 text-acc" : "bg-warn/25 text-warn")} data-no-i18n>✋ {isMyClaim(claim) ? t("moi") : claimWho(claim)}</span>
              )}
              {off && spellBtn}
              {pinned && pinBtn}
              <span className={ACTIONS}>
                {!readOnly && entry.kind === "typst" && !isMain && <button title="Définir comme fichier principal" aria-label="Définir comme fichier principal" className={ACT} onClick={stop(() => void setMainFile(root, path))}>★</button>}
                {!readOnly && !dir && !isMain && (
                  <button title="Insérer dans le code" aria-label="Insérer dans le code" className={ACT} onClick={stop(() => {
                    const rel = pathFromActive(root, path);
                    editors[root]?.insert(entry.kind === "typst" ? `#include "${rel}"\n` : entry.kind === "image" || entry.kind === "pdf" ? imageCode(root, path, path) + "\n" : `"${rel}"`);
                  })}>⤴</button>
                )}
                {!readOnly && !step && entry.kind === "typst" && !isMain && <button title="Avancement : à écrire, en cours, à relire, fini" aria-label="Avancement de ce chapitre" className={ACT} onClick={stop(openSteps)}>◔</button>}
                {!off && spellBtn}
                {!pinned && pinBtn}
                {!readOnly && <>
                  {dir ? <button title="Nouveau fichier dans ce dossier" aria-label="Nouveau fichier dans ce dossier" className={ACT} onClick={stop(() => void newFile(root, path))}>＋</button>
                    : <button title="Je travaille sur ce fichier : prévient vos collègues tout de suite, sans rien envoyer de votre travail" aria-label="Je travaille sur ce fichier" className={ACT} onClick={stop(() => void toggleClaim(root, path))}>✋</button>}
                  <button title={dir ? "Renommer" : "Renommer (double-clic)"} aria-label="Renommer" className={ACT} onClick={stop(() => void renameEntry(root, path))}>✎</button>
                  <button title="Mettre à la corbeille" aria-label="Mettre à la corbeille" className="text-[12px] text-dim hover:text-bad" onClick={stop(() => void deleteEntry(root, path))}>✕</button>
                </>}
              </span>
              {isMain && <span className="shrink-0 rounded-full bg-acc/20 px-2 py-0.5 text-[10px] font-semibold leading-4 tracking-wide text-acc" title="Fichier principal : celui que Typst compile" data-testid="main-badge" data-no-i18n>MAIN</span>}
            </div>
          );
        })}
        {!rows.length && <div className="px-3 py-2 text-dim">{filtering ? "Aucun fichier ne porte ce nom." : "Dossier vide."}</div>}
      </div>
      {readOnly ? <p className="px-3 pt-4 text-[11px] text-dim">Cliquez sur un fichier pour le lire. Les images et les PDF s'ouvrent aussi.</p> : <><div className={cx("mx-3 mt-4 rounded border border-dashed p-3 text-center text-[12px]", drop ? "border-acc bg-acc/10 text-acc" : "border-line text-dim")}>
        Glissez ici des images, PDF ou fichiers .typ depuis le bureau
        <div className="mt-1 text-[11px]">Ils seront copiés dans {project.selectedDir ? project.selectedDir + "/" : "assets/ (images, PDF) ou la racine (.typ)"}</div>
      </div>
      <div className="px-3 pt-3 text-[11px] text-dim">Au survol d'une ligne : ★ en faire le fichier principal · ⤴ insérer dans le code · ✎ renommer · 📌 épingler · ◔ avancement · ✋ « je travaille dessus » · <span className="line-through">abc</span> sans orthographe</div></>}
    </div>
  );
}
