// Window over the application (closed by Esc or a click beside it).
import { useEffect, type ReactNode } from "react";
import { useStore } from "../store";
import { cx } from "./ui";

export const closeModal = () => useStore.setState({ modal: null });

/**
 * May the window close? `busy`: a job started from it is not finished, nothing closes it (its result would be lost from sight).
 * `filled`: something is written in it, a click beside is too easily an accident; Esc and « Annuler » still close it.
 */
export const mayClose = (how: "beside" | "esc", { busy, filled }: { busy?: boolean; filled?: boolean }) => !busy && (how === "esc" || !filled);

export function Dialog({ title, children, onClose = closeModal, wide, busy, filled }: { title: string; children: ReactNode; onClose?: () => void; wide?: boolean | "full"; busy?: boolean; filled?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && mayClose("esc", { busy, filled }) && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose, busy, filled]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && mayClose("beside", { busy, filled }) && onClose()}>
      <div className={cx("max-h-[85vh] overflow-auto rounded-lg border border-line bg-pane p-5 shadow-2xl", wide === "full" ? "w-[min(1100px,94vw)]" : wide ? "w-[760px]" : "w-[440px]")} role="dialog" aria-label={title}>
        <h2 className="mb-3 text-[15px] font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}
