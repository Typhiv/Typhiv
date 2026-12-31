// Left panel, with its draggable width.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { setPref } from "../actions";
import { SIDE_DEFAULT, sideWidth } from "../lib/side-width";
import { useStore } from "../store";

/** Left panel: its right edge can be dragged with the mouse (double-click: original width). */
export function SidePanel({ children }: { children: ReactNode }) {
  const saved = useStore((s) => s.settings.prefs["sideWidth"]);
  const box = useRef<HTMLElement>(null);
  const stop = useRef<(() => void) | null>(null);
  const [live, setLive] = useState<number | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    const left = box.current?.getBoundingClientRect().left ?? 0;
    let v: number | null = null;
    const move = (ev: MouseEvent) => { v = sideWidth(ev.clientX - left, window.innerWidth); setLive(v); };
    const up = () => { stop.current?.(); if (v !== null) void setPref("sideWidth", v).finally(() => setLive(null)); };
    stop.current = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); document.body.style.userSelect = ""; document.body.style.cursor = ""; stop.current = null; };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  return (
    <>
      <aside ref={box} className="flex shrink-0 flex-col border-r border-line bg-pane" style={{ width: live ?? sideWidth(saved, window.innerWidth) }}>{children}</aside>
      <div role="separator" aria-orientation="vertical" title="Glissez pour élargir le panneau (double-clic : largeur d'origine)" data-side-resize
        className="relative z-10 -mx-[3px] w-[7px] shrink-0 cursor-col-resize hover:bg-acc/40" onMouseDown={start} onDoubleClick={() => void setPref("sideWidth", SIDE_DEFAULT)} />
    </>
  );
}
