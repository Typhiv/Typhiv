// "Pinned" section of the home page, foldable like "Recent": all the pinned folders and files,
// reopened in one click. (No more 📌 button in the left bar or next to the project name.)
import { movePinnedFolder, openPinnedFile, openProjectAt, pinPickedFolder, revealFolder, togglePinFile, unpinFolder } from "../actions";
import { colorOf, nameOf, whenLabel, type HomeProject } from "../lib/covers";
import { PINNED_FILES_PREF, PINNED_PREF, PINNED_VIEW_PREF, pinnedFileLabel, pinnedFiles, pinnedFolders, pinnedLabels } from "../lib/pinned";
import { useStore } from "../store";
import { Cover, useCards } from "./Cover";
import { Section } from "./TemplateBrowser";
import { cx } from "./ui";
import { ViewToggle } from "./ViewToggle";

/**
 * "Pinned" section of the home page, foldable like "Recent": covers with their preview, or a list (asked by the user on 1 Jan 2027);
 * one line per file. With, on hover, ways to move it up, move it down, show it in the Explorer or unpin it.
 */
export function PinnedSection({ onMenu }: { onMenu?: (e: React.MouseEvent, p: HomeProject) => void }) {
  const foldersRaw = useStore((s) => s.settings.prefs[PINNED_PREF]);
  const filesRaw = useStore((s) => s.settings.prefs[PINNED_FILES_PREF]);
  const folders = pinnedFolders({ [PINNED_PREF]: foldersRaw });
  const files = pinnedFiles({ [PINNED_FILES_PREF]: filesRaw });
  const labels = pinnedLabels(folders);
  const prefs = useStore((s) => s.settings.prefs);
  const asList = prefs[PINNED_VIEW_PREF] === "list";
  const cards = useCards(folders);
  const menu = (i: number) => (e: React.MouseEvent) => onMenu?.(e, { root: folders[i]!, label: labels[i]!, pinned: true });
  const small = "rounded px-1.5 text-[13px] leading-4 text-dim hover:bg-line hover:text-fg disabled:invisible";
  const hover = "px-2 text-dim opacity-0 group-hover:opacity-100 focus:opacity-100";
  return (
    <Section prefKey="welcomePinnedOpen" title="Épinglés" count={folders.length + files.length}
      right={<><button className="text-[11px] text-dim hover:text-fg" title="Choisir un dossier à garder sous la main" onClick={() => void pinPickedFolder()}>Épingler un dossier…</button>{folders.length > 0 && <ViewToggle prefKey={PINNED_VIEW_PREF} />}</>}>
      {folders.length + files.length === 0 && (
        <div className="text-dim">Rien d'épinglé pour l'instant. Survolez un projet et cliquez sur 📌, ou cliquez sur 📌 à côté d'un fichier dans un projet.</div>
      )}
      <div data-testid="welcome-pinned">
        {!asList && folders.length > 0 && (
          <div className="cover-grid" data-testid="pinned-covers">
            {folders.map((p, i) => (
              <div key={p} className="group relative" onContextMenu={menu(i)}>
                <button onClick={() => void openProjectAt(p)} className="block w-full rounded-lg text-left" title={p}>
                  <Cover color={colorOf(prefs, p)} name={nameOf(p)} image={cards[p]?.cover} />
                  <span className="mt-2 block truncate text-[13px] font-medium" data-no-i18n>{labels[i]}</span>
                  <span className="block h-4 truncate text-[11px] leading-4 text-dim group-hover:invisible group-focus-within:invisible" data-no-i18n>{whenLabel(cards[p]?.modified ?? 0)}</span>
                </button>
                <div className="absolute bottom-0 left-0 hidden h-4 items-center gap-0.5 group-hover:flex group-focus-within:flex">
                  <button className={small} disabled={i === 0} title="Avancer d'une place" aria-label="Avancer d'une place" onClick={() => void movePinnedFolder(p, -1)}>←</button>
                  <button className={small} disabled={i === folders.length - 1} title="Reculer d'une place" aria-label="Reculer d'une place" onClick={() => void movePinnedFolder(p, 1)}>→</button>
                  <button className={small} title="Montre ce dossier dans l'Explorateur de fichiers" aria-label="Ouvrir l'emplacement" onClick={() => void revealFolder(p)}>📂</button>
                  <button className={small} title="Désépingler (le dossier n'est pas supprimé)" aria-label="Désépingler" onClick={() => void unpinFolder(p)}>✕</button>
                </div>
              </div>
            ))}
          </div>
        )}
        {asList && folders.map((p, i) => (
          <div key={p} className="group flex items-center rounded hover:bg-raise" onContextMenu={menu(i)}>
            <button onClick={() => void openProjectAt(p)} className="min-w-0 flex-1 truncate px-2 py-1.5 text-left" title={p}>
              <span className="font-medium" data-no-i18n>📁 {labels[i]}</span> <span className="font-mono text-[11px] text-dim" data-no-i18n>{p}</span>
            </button>
            <button className={cx(hover, "hover:text-fg disabled:invisible")} disabled={i === 0} title="Monter" aria-label="Monter" onClick={() => void movePinnedFolder(p, -1)}>↑</button>
            <button className={cx(hover, "hover:text-fg disabled:invisible")} disabled={i === folders.length - 1} title="Descendre" aria-label="Descendre" onClick={() => void movePinnedFolder(p, 1)}>↓</button>
            <button className={cx(hover, "hover:text-fg")} title="Montre ce dossier dans l'Explorateur de fichiers" aria-label="Ouvrir l'emplacement" onClick={() => void revealFolder(p)}>📂</button>
            <button className={cx(hover, "hover:text-bad")} title="Désépingler (le dossier n'est pas supprimé)" aria-label="Désépingler" onClick={() => void unpinFolder(p)}>✕</button>
          </div>
        ))}
        {files.map((f) => {
          const { name, project } = pinnedFileLabel(f);
          return (
            <div key={`${f.root}\n${f.path}`} className="group flex items-center rounded hover:bg-raise">
              <button onClick={() => void openPinnedFile(f)} className="min-w-0 flex-1 truncate px-2 py-1.5 text-left" title={`${f.root} › ${f.path}`}>
                <span className="font-medium" data-no-i18n>📄 {name}</span> <span className="text-[11px] text-dim" data-no-i18n>{project} › {f.path}</span>
              </button>
              <button className={cx(hover, "hover:text-bad")} title="Désépingler (le fichier n'est pas supprimé)" aria-label="Désépingler" onClick={() => void togglePinFile(f.root, f.path)}>✕</button>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
