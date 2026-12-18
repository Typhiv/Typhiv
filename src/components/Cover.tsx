// Couverture d'un projet : un livre de couleur, avec la vraie première page du document quand elle est connue.
import { useEffect, useState } from "react";
import { api, type ProjectCard } from "../api";
import { COVER_COLORS } from "../lib/covers";
import { useStore } from "../store";
import { cx } from "./ui";

export function Cover({ color, name, image, className }: { color: number; name: string; image?: string | null; className?: string }) {
  const c = COVER_COLORS[color] ?? COVER_COLORS[0];
  return (
    <span className={cx("cover", className)} style={{ "--cover": c.bg, "--cover-fg": c.fg } as React.CSSProperties} data-cover={color}>
      {image
        ? <img src={image} alt="" draggable={false} loading="lazy" className="cover-page" />
        : <span className="cover-name" data-no-i18n>{name}</span>}
    </span>
  );
}

/** Choix de la couleur, au clavier comme à la souris. */
export function ColorPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex gap-2" role="radiogroup" aria-label="Couleur de la couverture">
      {COVER_COLORS.map((c, i) => (
        <button key={c.name} type="button" role="radio" aria-checked={value === i} aria-label={c.name} title={c.name} onClick={() => onChange(i)}
          className={cx("size-7 rounded-full border-2", value === i ? "border-fg" : "border-transparent hover:border-line")} style={{ background: c.bg }} />
      ))}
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
