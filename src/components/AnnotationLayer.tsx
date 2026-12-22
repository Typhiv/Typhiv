// Annotations par-dessus une page pendant la présentation (fenêtre principale et écran du présentateur) : dessin des
// annotations en points (comme le calque Typst), outils (stylo, surligneur, flèche, cadre, étiquette, encadré Typst, gomme,
// choisir : déplacer, agrandir par les poignées, double-clic pour réécrire) et pointeur laser. Une étiquette ou un encadré Typst
// s'écrit dans une petite fenêtre, avec l'aperçu en direct dans la fenêtre et sur la page (comme dans Typage). Souris, doigt et stylet passent par les mêmes évènements (« pointer »). Règles : src/lib/annotations.ts.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { t } from "../i18n";
import {
  arrowGeom, bounds, TYPST_SIZE, COCHE, COEUR, COLORS, CROIX, formeStroke, handleAt, handles, hit, moved, newId, recolored, resized, simplify, starPoints,
  type Ann, type Forme, type Handle, type Pointe, type Pt,
} from "../lib/annotations";
import type { LayerOp } from "../lib/second-window";

export type Tool = "stylo" | "surligneur" | "fleche" | "cadre" | "forme" | "texte" | "typst" | "gomme" | "deplacer" | "laser";
export interface Pen { color: string; label: string; code: string; forme: Forme; pointe: Pointe }
export const DEFAULT_PEN: Pen = { color: COLORS[0], label: "Important", code: "#important-box[Important]", forme: "etoile", pointe: "simple" };
/** Outils où l'on peut prendre une annotation : la déplacer en la tirant, l'agrandir par ses poignées, la réécrire d'un double-clic. */
const HANDS: (Tool | null)[] = ["deplacer", "texte", "typst"];

/** Aperçus des encadrés Typst (même code, même largeur : dessiné une fois). */
const stickers = new Map<string, Promise<{ url: string; w: number; h: number; pad: number } | { error: string }>>();
function sticker(root: string, code: string, l?: number, taille?: number) {
  const key = `${l ?? ""}\n${taille ?? ""}\n${code}`;
  let got = stickers.get(key);
  if (!got) {
    got = api.annotationPreview(root, code, l, taille)
      .then((r) => ({ url: URL.createObjectURL(new Blob([r.svg], { type: "image/svg+xml" })), w: r.width, h: r.height, pad: r.pad ?? 0 }))
      .catch((e) => ({ error: String(e) }));
    stickers.set(key, got);
  }
  return got;
}

function useSticker(root: string, a: Ann, skip = false) {
  const [s, setS] = useState<{ url: string; w: number; h: number; pad: number } | { error: string } | null>(null);
  const code = a.type === "typst" && !skip ? a.code : null, l = a.type === "typst" ? a.l : undefined, taille = a.type === "typst" ? a.taille : undefined;
  useEffect(() => {
    if (code === null) return;
    let live = true;
    void sticker(root, code, l, taille).then((r) => live && setS(r));
    return () => { live = false; };
  }, [root, code, l, taille]);
  return s;
}

const pts = (ps: Pt[]) => ps.map((p) => p.join(",")).join(" ");

function Arrow({ a }: { a: Extract<Ann, { type: "fleche" }> }) {
  const g = arrowGeom(a);
  return (
    <g>
      <line x1={g.line[0][0]} y1={g.line[0][1]} x2={g.line[1][0]} y2={g.line[1][1]} stroke={a.couleur} strokeWidth={a.epaisseur} strokeLinecap="round" />
      {g.heads.map((h, k) => <polygon key={k} points={pts(h)} fill={a.couleur} strokeLinejoin="round" />)}
    </g>
  );
}

/** Étiquette : largeur mesurée sur le vrai texte, texte centré (avant : largeur devinée, texte collé à gauche). */
function Label({ a, onSize }: { a: Extract<Ann, { type: "texte" }>; onSize?: (id: string, s: { w: number; h: number }) => void }) {
  const ref = useRef<SVGTextElement>(null);
  const [w, setW] = useState<number | null>(null);
  const h = bounds(a).h;
  useLayoutEffect(() => {
    const len = ref.current?.getComputedTextLength?.();
    if (len) setW(len + a.taille * 0.9);
  }, [a.texte, a.taille]);
  useEffect(() => { if (w) onSize?.(a.id, { w, h }); }, [w, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const width = w ?? bounds(a).w;
  return (
    <g>
      <rect x={a.x} y={a.y} width={width} height={h} rx={3} fill={a.couleur} />
      <text ref={ref} x={a.x + width / 2} y={a.y + h / 2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontWeight={700} fontSize={a.taille}
        fontFamily="Inter, system-ui, sans-serif">{a.texte}</text>
    </g>
  );
}

function Shape2({ a }: { a: Extract<Ann, { type: "forme" }> }) {
  const at = (q: Pt): Pt => [a.x + a.l * q[0], a.y + a.h * q[1]];
  const sw = formeStroke(a);
  switch (a.forme) {
    case "etoile": return <polygon points={pts(starPoints(a.x, a.y, a.l, a.h))} fill={a.couleur} strokeLinejoin="round" />;
    case "coche": return <polyline points={pts(COCHE.map(at))} fill="none" stroke={a.couleur} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />;
    case "croix": return <g>{CROIX.map(([p, q], k) => { const [x1, y1] = at(p), [x2, y2] = at(q); return <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} stroke={a.couleur} strokeWidth={sw} strokeLinecap="round" />; })}</g>;
    case "cercle": return <ellipse cx={a.x + a.l / 2} cy={a.y + a.h / 2} rx={a.l / 2} ry={a.h / 2} fill="none" stroke={a.couleur} strokeWidth={a.epaisseur} />;
    case "coeur": {
      const d = `M ${at(COEUR.start).join(" ")} ` + COEUR.parts.map((c) => `C ${c.map((q) => at(q).join(" ")).join(", ")}`).join(" ") + " Z";
      return <path d={d} fill={a.couleur} />;
    }
  }
}

function Shape({ root, a, onSize, ghost }: { root: string; a: Ann; onSize?: (id: string, s: { w: number; h: number }) => void; ghost?: { w: number; h: number } }) {
  const st = useSticker(root, a, !!ghost);
  useEffect(() => { if (st && "url" in st) onSize?.(a.id, { w: st.w, h: st.h }); }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
  if (ghost && a.type === "typst") {
    const w = a.l ?? ghost.w;
    return <rect x={a.x} y={a.y} width={w} height={a.fixe ? ghost.h : (ghost.h * w) / Math.max(ghost.w, 1)} fill="none" stroke="#2563eb" strokeDasharray="5 4" />;
  }
  switch (a.type) {
    case "trait":
      return a.points.length === 1
        ? <circle cx={a.points[0]![0]} cy={a.points[0]![1]} r={a.epaisseur / 2} fill={a.couleur} opacity={a.opacite ?? 1} />
        : <polyline points={a.points.map((p) => p.join(",")).join(" ")} fill="none" stroke={a.couleur} strokeWidth={a.epaisseur} strokeLinecap="round" strokeLinejoin="round" opacity={a.opacite ?? 1} />;
    case "fleche": return <Arrow a={a} />;
    case "cadre": return <rect x={Math.min(a.x, a.x + a.l)} y={Math.min(a.y, a.y + a.h)} width={Math.abs(a.l)} height={Math.abs(a.h)} rx={3} fill="none" stroke={a.couleur} strokeWidth={a.epaisseur} />;
    case "forme": return <Shape2 a={a} />;
    case "texte": return <Label a={a} onSize={onSize} />;
    case "typst": {
      if (!st) return <rect x={a.x} y={a.y} width={a.l ?? 120} height={40} fill="none" stroke="#888" strokeDasharray="4 3" />;
      if ("error" in st) return <g><rect x={a.x} y={a.y} width={a.l ?? 160} height={28} fill="#fdecec" stroke="#c0262d" /><text x={a.x + 4} y={a.y + 18} fontSize={10} fill="#c0262d">{st.error.slice(0, 60)}</text></g>;
      // L'image a une marge (indices, exposants) : elle commence un peu avant l'encadré.
      return <image href={st.url} x={a.x - st.pad} y={a.y - st.pad} width={st.w + 2 * st.pad} height={st.h + 2 * st.pad} />;
    }
  }
}

/** Calque d'une page : `width` × `height` en points ; la boîte qui le contient doit avoir la taille de la page à l'écran. */
export function AnnotationLayer({ root, page, width, height, anns, tool, pen, onOp, laser, onLaser }: {
  root: string; page: number; width: number; height: number; anns: Ann[];
  tool: Tool | null; pen: Pen; onOp?: (op: LayerOp) => void;
  /** Pointeur laser à montrer (en points). */
  laser?: Pt | null;
  onLaser?: (at: Pt | null) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [draft, setDraft] = useState<Ann | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [own, setOwn] = useState<Pt | null>(null);
  const sizes = useRef<Record<string, { w: number; h: number }>>({});
  const drag = useRef<{ from: Pt; ann: Ann; pointer: number; handle?: Handle } | null>(null);
  /** Clic sur un endroit vide avec l'outil étiquette ou encadré : la fenêtre d'écriture s'ouvre au relâcher (pas pendant un double-clic). */
  const fresh = useRef<Pt | null>(null);
  const [edit, setEdit] = useState<{ ann: Written; live: Written; isNew: boolean } | null>(null);
  const editRef = useRef(edit);
  editRef.current = edit;
  const open = (ann: Written, isNew: boolean) => { setSel(null); setEdit({ ann, live: ann, isNew }); };
  const toPt = (e: { clientX: number; clientY: number }): Pt => {
    const m = svg.current?.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  useEffect(() => { setSel(null); setDraft(null); }, [page, tool]);
  useEffect(() => { setEdit(null); }, [page]);
  // Une couleur choisie pendant qu'une annotation est sélectionnée : elle prend cette couleur.
  const lastColor = useRef(pen.color);
  useEffect(() => {
    if (pen.color === lastColor.current) return;
    lastColor.current = pen.color;
    const a = sel ? anns.find((x) => x.id === sel) : null;
    if (a && onOp) { const b = recolored(a, pen.color); if (b !== a) onOp({ kind: "replace", page, ann: b }); }
  }, [pen.color]); // eslint-disable-line react-hooks/exhaustive-deps
  // Suppr : enlève l'annotation choisie avec « Déplacer ».
  useEffect(() => {
    if (!sel) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (editRef.current || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault(); e.stopPropagation();
      onOp?.({ kind: "remove", page, id: sel });
      setSel(null);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [sel, page, onOp]);

  const width3 = (k: number) => Math.max(1.5, (width / 600) * k); // épaisseur à l'échelle de la page
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!tool || tool === "laser" || !onOp) return;
    e.stopPropagation();
    if (editRef.current) return; // la fenêtre d'écriture est ouverte
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const p = toPt(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const id = newId();
    switch (tool) {
      case "stylo": setDraft({ id, type: "trait", points: [p], couleur: pen.color, epaisseur: width3(2.2) }); break;
      case "surligneur": setDraft({ id, type: "trait", points: [p], couleur: pen.color, epaisseur: width3(10), opacite: 0.35 }); break;
      case "fleche": setDraft({ id, type: "fleche", de: p, a: p, couleur: pen.color, epaisseur: width3(2.5), ...(pen.pointe !== "simple" ? { pointe: pen.pointe } : {}) }); break;
      case "cadre": setDraft({ id, type: "cadre", x: p[0], y: p[1], l: 0, h: 0, couleur: pen.color, epaisseur: width3(2) }); break;
      case "forme": setDraft({ id, type: "forme", forme: pen.forme, x: p[0], y: p[1], l: 0, h: 0, couleur: pen.color, epaisseur: width3(2.5) }); break;
      case "gomme": { const a = hit(anns, p, width / 120, sizes.current); if (a) onOp({ kind: "remove", page, id: a.id }); break; }
      case "texte": case "typst": case "deplacer": {
        e.preventDefault(); // sinon le clic reprend le curseur à la fenêtre d’écriture qui va s’ouvrir
        // Une poignée de l'annotation choisie : l'agrandir. Une annotation : la choisir, et la déplacer en tirant.
        const cur = sel ? anns.find((x) => x.id === sel) : null;
        const h = cur ? handleAt(cur, p, width / 90, sizes.current[cur.id]) : null;
        if (cur && h) { drag.current = { from: p, ann: cur, pointer: e.pointerId, handle: h }; break; }
        const a = hit(anns, p, width / 120, sizes.current);
        setSel(a?.id ?? null);
        if (a) drag.current = { from: p, ann: a, pointer: e.pointerId };
        else if (tool !== "deplacer") fresh.current = p; // endroit vide : écrire une nouvelle étiquette ou un encadré
        break;
      }
    }
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === "laser") { const p = toPt(e); setOwn(p); onLaser?.(p); return; }
    if (!tool) return;
    const p = toPt(e);
    if (tool === "gomme" && e.buttons === 1 && onOp) { const a = hit(anns, p, width / 120, sizes.current); if (a) onOp({ kind: "remove", page, id: a.id }); return; }
    const d = drag.current;
    if (d) { setDraft(d.handle ? resized(d.ann, d.handle, p, sizes.current[d.ann.id]) : moved(d.ann, p[0] - d.from[0], p[1] - d.from[1])); return; }
    setDraft((x) => {
      if (!x) return x;
      if (x.type === "trait") return { ...x, points: [...x.points, p] };
      if (x.type === "fleche") return { ...x, a: p };
      if (x.type === "cadre" || x.type === "forme") return { ...x, l: p[0] - x.x, h: p[1] - x.y };
      return x;
    });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    const x = draft;
    setDraft(null);
    const f = fresh.current;
    fresh.current = null;
    if (f && onOp && (tool === "texte" || tool === "typst")) {
      const id = newId();
      open(tool === "texte"
        ? { id, type: "texte", x: f[0], y: f[1], texte: pen.label.trim() || t("Important"), couleur: pen.color, taille: Math.max(10, width / 40) }
        : { id, type: "typst", x: f[0], y: f[1], code: pen.code }, true);
      return;
    }
    if (!x || !onOp) return;
    if (d) { if (x !== d.ann) onOp({ kind: "replace", page, ann: x }); return; }
    if (x.type === "trait") onOp({ kind: "add", page, ann: { ...x, points: simplify(x.points, width / 1500) } });
    else if (x.type === "fleche") { if (Math.hypot(x.a[0] - x.de[0], x.a[1] - x.de[1]) > width / 100) onOp({ kind: "add", page, ann: x }); }
    else if (x.type === "cadre") { if (Math.abs(x.l) > 3 && Math.abs(x.h) > 3) onOp({ kind: "add", page, ann: { ...x, x: Math.min(x.x, x.x + x.l), y: Math.min(x.y, x.y + x.h), l: Math.abs(x.l), h: Math.abs(x.h) } }); }
    else if (x.type === "forme") {
      // Tirée : la taille voulue ; un simple clic : une forme de taille moyenne centrée sur le clic.
      const s = width / 14;
      const big = Math.abs(x.l) > 6 && Math.abs(x.h) > 6;
      onOp({ kind: "add", page, ann: big
        ? { ...x, x: Math.min(x.x, x.x + x.l), y: Math.min(x.y, x.y + x.h), l: Math.abs(x.l), h: Math.abs(x.h) }
        : { ...x, x: x.x - s / 2, y: x.y - s / 2, l: s, h: s } });
    }
  };
  const moving = drag.current ? drag.current.ann.id : null;
  const writing = edit?.ann.id ?? null;
  const shown = anns.filter((a) => a.id !== moving && a.id !== writing);
  const dbl = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!tool) return;
    e.stopPropagation();
    if (!HANDS.includes(tool) || !onOp) return;
    const a = hit(anns, toPt(e), width / 120, sizes.current);
    if (a && (a.type === "texte" || a.type === "typst")) open(a, false);
  };
  const ghost = drag.current?.handle && draft?.type === "typst" ? sizes.current[draft.id] ?? { w: 120, h: 40 } : undefined;
  const selected = sel ? anns.find((a) => a.id === sel) : null;
  const selBox = selected && !moving ? bounds(selected, sizes.current[selected.id]) : null;
  const knob = Math.max(4, width / 140);
  const dot = (tool === "laser" ? own : null) ?? laser ?? null;
  const cursor = tool === "laser" ? "none" : tool === "deplacer" ? "move" : tool === "gomme" ? "cell" : tool === "texte" || tool === "typst" ? "text" : tool ? "crosshair" : undefined;
  return (
    <>
    <svg ref={svg} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" data-testid="annotation-layer"
      style={{ pointerEvents: tool ? "auto" : "none", touchAction: tool ? "none" : undefined, cursor }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onPointerLeave={() => { if (tool === "laser") { setOwn(null); onLaser?.(null); } }}
      onClick={(e) => tool && e.stopPropagation()} onDoubleClick={dbl}>
      {shown.map((a) => <Shape key={a.id} root={root} a={a} onSize={(id, s) => { sizes.current[id] = s; }} />)}
      {draft && <Shape root={root} a={draft} ghost={ghost} />}
      {edit && <Shape root={root} a={edit.live} onSize={(id, s) => { sizes.current[id] = s; }} />}
      {selBox && <rect x={selBox.x - 3} y={selBox.y - 3} width={selBox.w + 6} height={selBox.h + 6} fill="none" stroke="#2563eb" strokeWidth={Math.max(1, width / 600)} strokeDasharray="5 4" />}
      {selected && !moving && HANDS.includes(tool) && handles(selected, sizes.current[selected.id]).map((x) => (
        <rect key={x.h} x={x.p[0] - knob} y={x.p[1] - knob} width={knob * 2} height={knob * 2} rx={x.h === "de" || x.h === "a" ? knob : 1.5}
          fill="#fff" stroke="#2563eb" strokeWidth={Math.max(1, width / 600)} data-handle={x.h}
          style={{ cursor: x.h === "e" ? "ew-resize" : x.h === "nw" || x.h === "se" ? "nwse-resize" : x.h === "ne" || x.h === "sw" ? "nesw-resize" : "crosshair" }} />
      ))}
      {dot && (
        <g pointerEvents="none">
          <circle cx={dot[0]} cy={dot[1]} r={width / 70} fill="#ff1a1a" opacity={0.25} />
          <circle cx={dot[0]} cy={dot[1]} r={width / 160} fill="#ff1a1a" />
        </g>
      )}
    </svg>
    {edit && onOp && (
      <AnnotationEditor root={root} ann={edit.ann} isNew={edit.isNew}
        onLive={(live) => setEdit((x) => (x ? { ...x, live } : x))}
        onCancel={() => setEdit(null)}
        onDone={(ann) => { setEdit(null); onOp(edit.isNew ? { kind: "add", page, ann } : { kind: "replace", page, ann }); }} />
    )}
    </>
  );
}

/** Une fenêtre d’écriture d’annotation est ouverte (les raccourcis de la présentation attendent). */
export const writing = () => typeof document !== "undefined" && !!document.querySelector("[data-testid=annotation-editor], [data-writing]");

type Written = Extract<Ann, { type: "texte" | "typst" }>;

/**
 * Fenêtre d'écriture d'une étiquette ou d'un encadré Typst : ce qui est tapé se voit tout de suite dans la fenêtre et sur la
 * page (le code est compilé un quart de seconde après la dernière frappe). Un code qui ne compile pas n'est jamais posé :
 * la page garde le dernier aperçu qui compilait, et « OK » attend.
 */
export function AnnotationEditor({ root, ann, isNew, onLive, onDone, onCancel }: {
  root: string; ann: Written; isNew: boolean; onLive: (a: Written) => void; onDone: (a: Written) => void; onCancel: () => void;
}) {
  const typst = ann.type === "typst";
  const [text, setText] = useState(typst ? ann.code : ann.texte);
  const [taille, setTaille] = useState(typst ? ann.taille ?? TYPST_SIZE : TYPST_SIZE);
  const [largeur, setLargeur] = useState<number | undefined>(typst ? ann.l : undefined);
  const [fixe, setFixe] = useState(typst ? !!ann.fixe : false);
  /** L'encadré tel qu'il sera posé : code, taille du texte, largeur (vide : automatique), taille verrouillée. */
  const built = (code: string): Written => {
    if (ann.type !== "typst") return ann;
    const { l: _l, taille: _t, fixe: _f, ...rest } = ann;
    return { ...rest, code, ...(largeur ? { l: largeur } : {}), ...(taille !== TYPST_SIZE ? { taille } : {}), ...(fixe ? { fixe: true } : {}) };
  };
  const [view, setView] = useState<{ for: string; url?: string; w?: number; h?: number; error?: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  // Curseur dans la zone de texte, aussi quand le clic qui a ouvert la fenêtre se termine après (sinon les lettres tapées
  // partaient comme raccourcis de la présentation : B, G, W…).
  useEffect(() => {
    const go = () => { if (document.activeElement !== area.current) { area.current?.focus(); area.current?.select(); } };
    go();
    const k = setTimeout(go, 120);
    return () => clearTimeout(k);
  }, []);
  useEffect(() => {
    if (!typst) { if (text.trim()) onLive({ ...ann, texte: text.trim() } as Written); return; }
    if (!text.trim()) { setView({ for: text, error: t("Écrivez du code Typst.") }); return; }
    let live = true;
    const k = setTimeout(() => {
      void sticker(root, text, largeur, taille).then((r) => {
        if (!live) return;
        if ("url" in r) { setView({ for: text, url: r.url, w: r.w + 2 * r.pad, h: r.h + 2 * r.pad }); onLive(built(text)); }
        else setView({ for: text, error: r.error });
      });
    }, 250);
    return () => { live = false; clearTimeout(k); };
  }, [text, taille, largeur, fixe]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = typst ? !!view?.url && view.for === text : !!text.trim();
  const done = () => { if (ok) onDone(typst ? built(text) : { ...ann, texte: text.trim() } as Written); };
  const num = (v: string, lo: number, hi: number) => { const x = Math.round(Number(v.replace(",", ".")) * 10) / 10; return Number.isFinite(x) && x >= lo ? Math.min(hi, x) : null; };
  const presets = typst ? CODES.map((c) => ({ label: c.label, value: c.code })) : LABELS.map((l) => ({ label: l, value: t(l) }));
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const host = (typeof document !== "undefined" && (document.fullscreenElement as HTMLElement | null)) || document.body;
  return createPortal(
    <div className="fixed left-4 top-4 z-[200] flex w-[460px] max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-lg bg-neutral-900/95 p-3 text-[13px] text-neutral-100 shadow-2xl"
      data-testid="annotation-editor" role="dialog" aria-label={typst ? "Encadré Typst" : "Étiquette"}
      onClick={stop} onPointerDown={stop} onDoubleClick={stop} onWheel={stop}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey || !typst)) { e.preventDefault(); done(); }
      }}>
      <div className="flex items-center justify-between">
        <b>{typst ? (isNew ? "Nouvel encadré Typst" : "Modifier l'encadré Typst") : (isNew ? "Nouvelle étiquette" : "Modifier l'étiquette")}</b>
        <span className="text-[11px] text-neutral-400">{typst ? "Ctrl+Entrée : ajouter · Échap : annuler" : "Entrée : ajouter · Échap : annuler"}</span>
      </div>
      <textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} rows={typst ? 5 : 2} spellCheck={!typst}
        aria-label={typst ? "Code Typst de l'encadré" : "Texte de l'étiquette"}
        className={"w-full resize-y rounded bg-neutral-800 px-2 py-1.5 text-neutral-100 outline-none focus:ring-1 focus:ring-sky-500 " + (typst ? "font-mono text-[12px]" : "")} />
      <div className="flex flex-wrap gap-1">
        {presets.map((x) => (
          <button key={x.label} className="rounded bg-neutral-800 px-2 py-0.5 text-[12px] text-neutral-300 hover:bg-neutral-700" title={x.value}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { setText(x.value); area.current?.focus(); }}>{t(x.label)}</button>
        ))}
      </div>
      {typst && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-neutral-300">
          <label className="flex items-center gap-1">Taille du texte
            <input type="number" min={4} max={400} step={1} value={taille} data-testid="annotation-editor-size" aria-label="Taille du texte en points"
              onChange={(e) => { const x = num(e.target.value, 4, 400); if (x) setTaille(x); }} className="w-16 rounded bg-neutral-800 px-1.5 py-0.5 text-right" /> pt
          </label>
          <label className="flex items-center gap-1">Largeur
            <input type="number" min={20} max={2000} step={10} value={largeur ?? ""} placeholder={t("auto")} data-testid="annotation-editor-width" aria-label="Largeur en points (vide : automatique)"
              onChange={(e) => setLargeur(e.target.value.trim() ? num(e.target.value, 20, 2000) ?? largeur : undefined)} className="w-20 rounded bg-neutral-800 px-1.5 py-0.5 text-right" /> pt
          </label>
          <label className="flex items-center gap-1" title="Verrouillée : agrandir l'encadré avec sa poignée ne change que sa largeur, le texte garde sa taille et se replace. Sinon, le texte grandit avec l'encadré.">
            <input type="checkbox" checked={fixe} onChange={(e) => setFixe(e.target.checked)} data-testid="annotation-editor-lock" />
            {fixe ? "🔒" : "🔓"} Taille verrouillée
          </label>
        </div>
      )}
      {typst && (
        <div className="max-h-56 overflow-auto rounded bg-white p-2" data-testid="annotation-editor-preview" aria-live="polite">
          {view?.url && <img src={view.url} alt={t("Aperçu")} style={{ width: (view.w ?? 0) * 1.33, maxWidth: "100%", opacity: view.for === text ? 1 : 0.5 }} />}
          {view?.error && <p className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-red-700"><span className="font-sans font-semibold">{t("Ne compile pas encore :")} </span>{view.error.slice(0, 300)}</p>}
          {!view && <p className="text-[12px] text-neutral-500">{t("Compilation…")}</p>}
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button className="rounded px-3 py-1 text-neutral-300 hover:bg-neutral-800" onClick={onCancel}>Annuler</button>
        <button className="rounded bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500 disabled:opacity-40" disabled={!ok} onClick={done}>{isNew ? "Ajouter sur la diapositive" : "Enregistrer"}</button>
      </div>
    </div>,
    host,
  );
}

const TOOLS: { id: Tool; glyph: string; label: string; key?: string }[] = [
  { id: "laser", glyph: "🔴", label: "Pointeur laser", key: "L" },
  { id: "stylo", glyph: "✏️", label: "Stylo", key: "D" },
  { id: "surligneur", glyph: "🖍️", label: "Surligneur" },
  { id: "fleche", glyph: "↗", label: "Flèche" },
  { id: "cadre", glyph: "▭", label: "Cadre" },
  { id: "forme", glyph: "★", label: "Formes : étoile, coche, croix, cercle, cœur" },
  { id: "texte", glyph: "🏷️", label: "Étiquette" },
  { id: "typst", glyph: "T", label: "Encadré Typst" },
  { id: "deplacer", glyph: "✥", label: "Choisir : déplacer, agrandir, double-clic pour réécrire (Suppr : enlever)" },
  { id: "gomme", glyph: "⌫", label: "Gomme" },
];
const LABELS = ["Important", "À retenir", "Attention", "?", "✓"];
const POINTES: { id: Pointe; glyph: string; label: string }[] = [
  { id: "simple", glyph: "→", label: "Une pointe" },
  { id: "double", glyph: "↔", label: "Une pointe à chaque bout" },
  { id: "aucune", glyph: "—", label: "Trait droit, sans pointe" },
];
const SHAPES: { id: Forme; glyph: string; label: string }[] = [
  { id: "etoile", glyph: "★", label: "Étoile" },
  { id: "coche", glyph: "✓", label: "Coche" },
  { id: "croix", glyph: "✗", label: "Croix" },
  { id: "cercle", glyph: "◯", label: "Cercle (tirez pour l'entourer)" },
  { id: "coeur", glyph: "♥", label: "Cœur" },
];

/** Le doigt ou le stylet a servi : boutons plus gros (demandé après un retour sur l'écran tactile). */
export function useTouch() {
  const [touch, setTouch] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches);
  useEffect(() => {
    const k = (e: PointerEvent) => setTouch(e.pointerType === "touch" || e.pointerType === "pen" ? true : e.pointerType === "mouse" ? false : touch);
    window.addEventListener("pointerdown", k, true);
    return () => window.removeEventListener("pointerdown", k, true);
  }, [touch]);
  return touch;
}
const CODES = [
  { label: "Important", code: "#important-box[Important]" },
  { label: "Attention", code: "#warning-box(title: \"Attention\")[…]" },
  { label: "Info", code: "#info-box[…]" },
  { label: "Astuce", code: "#tip-box[…]" },
  { label: "Formule", code: "$ a^2 + b^2 = c^2 $" },
];

/** Barre d'outils des annotations (fond sombre, pour la présentation). */
export function AnnotationToolbar({ tool, setTool, pen, setPen, onClear, onKeep, unkept }: {
  tool: Tool | null; setTool: (t: Tool | null) => void; pen: Pen; setPen: (p: Pen) => void;
  onClear?: () => void; onKeep?: () => void; unkept?: number;
}) {
  const touch = useTouch();
  const btn = (on: boolean) => "rounded leading-5 " + (touch ? "min-h-11 min-w-11 px-3 py-2 text-[22px] " : "px-2 py-1 text-[15px] ") + (on ? "bg-white text-black" : "text-neutral-200 hover:bg-neutral-700");
  const dot = touch ? "h-9 w-9" : "h-5 w-5";
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className={"flex flex-wrap items-center gap-1 rounded-lg bg-neutral-900/90 px-2 py-1.5 text-neutral-200 shadow-xl " + (touch ? "text-[15px]" : "text-[12px]")} data-testid="annotation-toolbar" data-touch={touch || undefined}
      onClick={stop} onPointerDown={stop} onDoubleClick={stop}>
      {TOOLS.map((x) => (
        <button key={x.id} className={btn(tool === x.id)} title={t(x.label) + (x.key ? ` (${x.key})` : "")} aria-label={x.label} aria-pressed={tool === x.id}
          onClick={() => setTool(tool === x.id ? null : x.id)}>{x.glyph}</button>
      ))}
      <span className="mx-1 h-5 w-px bg-neutral-700" />
      {COLORS.map((c) => (
        <button key={c} aria-label={t("Couleur {c}", { c })} title={c} onClick={() => setPen({ ...pen, color: c })}
          className={dot + " rounded-full border " + (pen.color === c ? "border-white ring-2 ring-white" : "border-neutral-600")} style={{ background: c }} />
      ))}
      {tool === "texte" && (
        <>
          <span className="mx-1 h-5 w-px bg-neutral-700" />
          <input value={pen.label} onChange={(e) => setPen({ ...pen, label: e.target.value })} aria-label="Texte de l'étiquette" className="w-32 rounded bg-neutral-800 px-2 py-0.5 text-neutral-100" />
          {LABELS.map((l) => <button key={l} className="rounded px-1.5 text-neutral-300 hover:bg-neutral-700" onClick={() => setPen({ ...pen, label: t(l) })}>{l}</button>)}
          <span className="text-neutral-500">Clic sur un endroit vide : nouvelle étiquette · tirer : déplacer · double-clic : réécrire</span>
        </>
      )}
      {tool === "typst" && (
        <>
          <span className="mx-1 h-5 w-px bg-neutral-700" />
          <input value={pen.code} onChange={(e) => setPen({ ...pen, code: e.target.value })} aria-label="Code Typst de l'encadré" spellCheck={false} className="w-72 rounded bg-neutral-800 px-2 py-0.5 font-mono text-neutral-100" />
          {CODES.map((c) => <button key={c.label} className="rounded px-1.5 text-neutral-300 hover:bg-neutral-700" title={c.code} onClick={() => setPen({ ...pen, code: c.code })}>{c.label}</button>)}
          <span className="text-neutral-500">Clic sur un endroit vide : nouvel encadré, avec l'aperçu en direct · tirer : déplacer · double-clic : réécrire</span>
        </>
      )}
      {tool === "fleche" && <>
        <span className="mx-1 h-5 w-px bg-neutral-700" />
        {POINTES.map((x) => <button key={x.id} className={btn(pen.pointe === x.id)} title={t(x.label)} aria-label={x.label} aria-pressed={pen.pointe === x.id} onClick={() => setPen({ ...pen, pointe: x.id })}>{x.glyph}</button>)}
      </>}
      {tool === "forme" && <>
        <span className="mx-1 h-5 w-px bg-neutral-700" />
        {SHAPES.map((x) => <button key={x.id} className={btn(pen.forme === x.id)} title={t(x.label)} aria-label={x.label} aria-pressed={pen.forme === x.id} onClick={() => setPen({ ...pen, forme: x.id })}>{x.glyph}</button>)}
        <span className="text-neutral-500">Clic : forme moyenne · tirer : la taille voulue</span>
      </>}
      {tool === "deplacer" && <><span className="mx-1 h-5 w-px bg-neutral-700" /><span className="text-neutral-500">Tirez les poignées pour agrandir · double-clic : réécrire · une couleur : la change · Suppr : enlever</span></>}
      {onClear && <><span className="mx-1 h-5 w-px bg-neutral-700" /><button className="rounded px-2 py-1 hover:bg-neutral-700" title="Enlever les annotations de cette page" onClick={onClear}>Effacer la page</button></>}
      {onKeep && <button className="rounded px-2 py-1 hover:bg-neutral-700 disabled:opacity-40" disabled={!unkept} title="Les garder dans le calque annotations.typ du projet" onClick={onKeep}>{t("Garder ({n})", { n: unkept ?? 0 })}</button>}
    </div>
  );
}
