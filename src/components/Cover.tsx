// Couverture d'un projet : un livre de couleur, avec la vraie première page du document quand elle est connue.
import { useEffect, useRef, useState } from "react";
import { api, type ProjectCard } from "../api";
import { COVER_COLORS, paint, PICKED, type CoverColor } from "../lib/covers";
import { useStore } from "../store";
import { cx } from "./ui";

export function Cover({ color, name, image, className, progress }: { color: CoverColor; name: string; image?: string | null; className?: string; /** chapitres finis : petite barre en bas */ progress?: ProjectCard["progress"] }) {
  const c = paint(color);
  return (
    <span className={cx("cover", className)} style={{ "--cover": c.bg, "--cover-fg": c.fg } as React.CSSProperties} data-cover={color}>
      {image
        ? <img src={image} alt="" draggable={false} loading="lazy" className="cover-page" />
        : <span className="cover-name" data-no-i18n>{name}</span>}
      {progress && <span className="cover-progress" data-testid="cover-progress"><span style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} /></span>}
    </span>
  );
}

/** Choix de la couleur, au clavier comme à la souris : une de celles proposées, ou n'importe laquelle (la palette du système). */
export function ColorPicker({ value, onChange }: { value: CoverColor; onChange: (n: CoverColor) => void }) {
  // En glissant dans la palette, la couleur change sans arrêt : on la montre aussitôt, on ne la garde qu'une fois posée.
  const [draft, setDraft] = useState<string | null>(null);
  const wait = useRef<{ timer: ReturnType<typeof setTimeout>; color: string } | null>(null);
  const save = useRef(onChange);
  save.current = onChange;
  const drop = () => { if (wait.current) clearTimeout(wait.current.timer); wait.current = null; };
  const keep = () => { const w = wait.current; drop(); if (w) save.current(w.color); };
  useEffect(() => keep, []); // menu fermé juste après le choix : il est gardé quand même
  const slide = (color: string) => { drop(); setDraft(color); wait.current = { color, timer: setTimeout(() => { keep(); setDraft(null); }, 250) }; };
  const other = draft ? paint(draft) : typeof value === "string" || value >= PICKED ? paint(value) : null;
  return (
    <div className="flex gap-1.5" role="radiogroup" aria-label="Couleur de la couverture">
      {COVER_COLORS.slice(0, PICKED).map((c, i) => (
        <button key={c.name} type="button" role="radio" aria-checked={value === i} aria-label={c.name} title={c.name} onClick={() => { drop(); setDraft(null); onChange(i); }}
          className={cx("size-7 rounded-full border-2", value === i && !draft ? "border-fg" : "border-transparent hover:border-line")} style={{ background: c.bg }} />
      ))}
      <label title="Autre couleur…" data-free-color className={cx("relative flex h-7 cursor-pointer items-center gap-1 overflow-hidden rounded-full border-2 px-2 text-[12px] focus-within:border-acc", other ? "border-fg" : "border-line hover:border-dim")}
        style={other ? { background: other.bg, color: other.fg } : undefined}>
        {!other && <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: "conic-gradient(#e5484d, #f5a623, #f7e04b, #46a758, #3e8ede, #8e4ec6, #e5484d)" }} />}
        <span>Autre</span>
        <input type="color" aria-label="Autre couleur…" value={(other ?? paint(value)).bg.toLowerCase()} onChange={(e) => slide(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

/** Couvertures (première page gardée) et dates de ces projets, relues au retour dans Typhiv. */
export function useCards(roots: string[]): Record<string, ProjectCard> {
  const rev = useStore((s) => s.coversRev);
  const [cards, setCards] = useState<Record<string, ProjectCard>>({});
  const key = roots.join("\n");
  useEffect(() => {
    let alive = true;
    const list = key ? key.split("\n") : [];
    const read = () => {
      if (list.length) void api.projectCards(list).then((l) => { if (alive && l) setCards(Object.fromEntries(list.map((r, i) => [r, l[i]!]))); }).catch(() => {});
    };
    read();
    window.addEventListener("focus", read);
    return () => { alive = false; window.removeEventListener("focus", read); };
  }, [key, rev]);
  return cards;
}
