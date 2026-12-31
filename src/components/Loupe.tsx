// Magnifier of the preview, shown by a long press.
import { useEffect, useRef, useState } from "react";
import { LOUPE_HOLD_MS, LOUPE_SIZE, LOUPE_SLIP, loupeView, type LoupeView } from "../lib/loupe";

/** Magnifier of the preview `box`. Also returns `swallow()`: true if the coming click is the end of a long press (to be ignored). */
export function useLoupe(box: React.RefObject<HTMLDivElement | null>) {
  const [view, setView] = useState<LoupeView | null>(null);
  const used = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | null = null;
    let on = false;
    const look = (x: number, y: number) => {
      const page = document.elementsFromPoint(x, y).map((n) => n.closest<HTMLElement>("[data-page]")).find((p) => p && el.contains(p));
      const img = page?.querySelector("img");
      if (page && img) setView(loupeView(page.getBoundingClientRect(), x, y, img.src));
    };
    const stop = () => {
      clearTimeout(timer);
      start = null;
      if (on) { on = false; setView(null); }
    };
    const down = (e: PointerEvent) => {
      used.current = false;
      if (e.button !== 0 || e.pointerType === "touch" || e.ctrlKey || e.metaKey || !(e.target as HTMLElement).closest("[data-page] img")) return;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => { if (start) { on = used.current = true; look(start.x, start.y); } }, LOUPE_HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (on) return look(e.clientX, e.clientY);
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > LOUPE_SLIP) stop();
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    for (const n of ["pointerup", "pointercancel", "blur"] as const) window.addEventListener(n, stop);
    return () => {
      stop();
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      for (const n of ["pointerup", "pointercancel", "blur"] as const) window.removeEventListener(n, stop);
    };
  }, [box]);
  return { view, swallow: () => used.current && !(used.current = false) };
}

export function Loupe({ view }: { view: LoupeView }) {
  const r = LOUPE_SIZE / 2;
  return (
    <div className="pointer-events-none fixed z-40 overflow-hidden rounded-full border-2 border-acc bg-white shadow-2xl" data-testid="loupe" aria-hidden
      style={{ width: LOUPE_SIZE, height: LOUPE_SIZE, left: view.x - r, top: view.y - r }}>
      <img src={view.url} alt="" draggable={false} style={{ position: "absolute", maxWidth: "none", width: view.w, height: view.h, left: view.left, top: view.top }} />
    </div>
  );
}
