// « Ce qui a changé dans ce fichier » (panneau Versions) : chaque passage a son bouton « Aller voir », et un clic sur une
// ligne ouvre le fichier à cette ligne.
import { useEffect, useMemo, useState } from "react";
import { followJump, openFile } from "../actions";
import { api, errMsg } from "../api";
import { t } from "../i18n";
import { lineInText, parseDiff, type DiffLine, type DiffView } from "../lib/diff-view";
import { isSuggestionFile } from "../lib/suggestions";
import { getProject } from "../store";
import { Dialog, closeModal } from "./Dialog";
import { Btn, cx } from "./ui";

/** Ouvre le fichier à l'endroit de cette ligne (retrouvée si le texte a bougé depuis le dernier enregistrement). */
export async function goToChange(root: string, path: string, at: DiffLine) {
  closeModal();
  await openFile(root, path);
  const text = getProject(root)?.buffers[path];
  await followJump(root, { kind: "file", file: path, line: text === undefined ? at.line : lineInText(text, at), column: 1, url: null, page: 0, x: 0, y: 0 });
}

export function DiffParts({ view, onGo }: { view: DiffView; /** absent : nulle part où aller */ onGo?: (l: DiffLine) => void }) {
  return (
    <div className="max-h-[60vh] space-y-3 overflow-auto rounded bg-bg p-2 font-mono text-[12px]" data-testid="diff-parts">
      {view.parts.map((p, k) => {
        const first = p.lines.find((l) => l.kind !== "same") ?? p.lines[0];
        return (
          <div key={k} className="w-max min-w-full">
            <div className="sticky left-0 mb-1 flex w-fit items-center gap-3 font-sans">
              <span className="text-dim">{t("Ligne {n}", { n: p.line })}</span>
              {onGo && first && <Btn onClick={() => onGo(first)} title="Ouvre le fichier à cet endroit">Aller voir →</Btn>}
            </div>
            {p.lines.map((l, i) => (
              <div key={i} data-no-i18n onClick={onGo && (() => { if (!window.getSelection()?.toString()) onGo(l); })}
                className={cx("whitespace-pre", l.kind === "add" ? "bg-ok/15 text-ok" : l.kind === "del" ? "bg-bad/15 text-bad" : "text-dim", onGo && "cursor-pointer hover:bg-raise")}>
                {l.kind === "add" ? "+" : l.kind === "del" ? "-" : " "}{l.text || " "}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function DiffModal({ root, path, staged }: { root: string; path: string; staged: boolean }) {
  const [diff, setDiff] = useState<string | null>(null);
  useEffect(() => { api.gitDiff(root, path, staged).then(setDiff).catch((e) => setDiff(errMsg(e))); }, [root, path, staged]);
  const view = useMemo(() => (diff === null ? null : parseDiff(diff)), [diff]);
  const reachable = view && !view.deleted && !isSuggestionFile(path);
  return (
    <Dialog title={path} wide>
      {view
        ? <DiffParts view={view} onGo={reachable ? (l) => void goToChange(root, path, l) : undefined} />
        : <pre className="max-h-[60vh] overflow-auto rounded bg-bg p-2 font-mono text-[12px] text-dim">{diff === null ? "Chargement…" : diff.trim() === "" ? "(aucune différence textuelle)" : diff}</pre>}
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-[11px] text-dim">{reachable && "Cliquez sur une ligne pour aller à cet endroit du fichier."}</span>
        <Btn onClick={closeModal}>Fermer</Btn>
      </div>
    </Dialog>
  );
}
