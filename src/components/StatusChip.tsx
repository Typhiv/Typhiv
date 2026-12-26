// Label of a project, the same on its cover and in the open project: a click opens the choice.
import { useEffect, useState } from "react";
import { setStatus } from "../actions";
import type { ProjectState, ProjectStatus } from "../api";
import { t } from "../i18n";
import { STATE_COLORS, STATE_NAMES, STATES } from "../lib/status";
import { cx } from "./ui";

const Dot = ({ state }: { state: ProjectState }) => <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: STATE_COLORS[state] }} />;

/** `locked`: read only, the label is visible but cannot be changed. `empty`: button class when there is no label. */
export function StatusChip({ root, status, locked, className, empty }: { root: string; status: ProjectStatus | null | undefined; locked?: boolean; className?: string; empty?: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!at) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setAt(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [at]);
  const state = status?.state as ProjectState | undefined;
  if (!state && locked) return null;
  const who = status?.by ? t("Choisi par {who}", { who: status.by }) : "";
  const pick = (s: ProjectState | null) => { setAt(null); void setStatus(root, s); };
  return (
    <>
      <button data-testid="status-chip" data-state={state ?? ""} disabled={locked} aria-haspopup="menu" title={[t(locked ? "État du projet" : "État du projet : cliquer pour le changer"), who].filter(Boolean).join(" · ")}
        className={cx("flex items-center gap-1 rounded-full border border-line bg-pane px-2 text-[11px] leading-[18px]", locked ? "" : "hover:border-acc", state ? "text-fg" : cx("text-dim", empty), className)}
        onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setAt({ x: r.left, y: r.bottom + 4 }); }}>
        {state ? <><Dot state={state} /><span>{STATE_NAMES[state]}</span></> : <span>+ Étiquette</span>}
      </button>
      {at && (
        <div className="fixed inset-0 z-[80]" onMouseDown={() => setAt(null)} onClick={(e) => e.stopPropagation()}>
          <div role="menu" aria-label="État du projet" className="fixed w-44 rounded-lg border border-line bg-pane p-1 shadow-xl" style={{ left: Math.min(at.x, window.innerWidth - 184), top: Math.min(at.y, window.innerHeight - 190) }} onMouseDown={(e) => e.stopPropagation()}>
            {STATES.map((s) => (
              <button key={s} role="menuitemradio" aria-checked={s === state} className={cx("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-raise", s === state && "font-semibold")} onClick={() => pick(s)}><Dot state={s} /><span>{STATE_NAMES[s]}</span></button>
            ))}
            {state && <button role="menuitem" className="mt-1 w-full rounded border-t border-line px-2 py-1.5 text-left text-[12px] text-dim hover:bg-raise hover:text-fg" onClick={() => pick(null)}>Enlever l'étiquette</button>}
          </div>
        </div>
      )}
    </>
  );
}
