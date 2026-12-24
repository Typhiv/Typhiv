// Annotations posées pendant la présentation (demandé par l'utilisateur, 21.12.2026) : stylo, surligneur, flèche, cadre,
// étiquette, encadré Typst. Gardées en mémoire tant que le projet est ouvert ; à la fermeture, Typhiv propose de les garder
// dans un calque : `annotations.json` (les données, ce fichier-ci les lit et les écrit) et `annotations.typ` (le dessin
// en Typst, crates/typhive-core/src/calque.typ). Positions en points depuis le coin en haut à gauche de la page.
// Règles sans effet de bord, testées seules.

export type Pt = [number, number];
interface Base { id: string }
export type Ann = Base & (
  | { type: "trait"; points: Pt[]; couleur: string; epaisseur: number; opacite?: number }
  | { type: "fleche"; de: Pt; a: Pt; couleur: string; epaisseur: number; pointe?: Pointe }
  | { type: "forme"; forme: Forme; x: number; y: number; l: number; h: number; couleur: string; epaisseur: number }
  | { type: "cadre"; x: number; y: number; l: number; h: number; couleur: string; epaisseur: number }
  | { type: "texte"; x: number; y: number; texte: string; couleur: string; taille: number }
  /** `taille` : taille du texte (14 points si absente) ; `fixe` : agrandir l'encadré ne change que sa largeur, pas la taille du texte. */
  | { type: "typst"; x: number; y: number; l?: number; code: string; taille?: number; fixe?: boolean }
);
export type AnnType = Ann["type"];
/** Bout d'une flèche : une pointe (par défaut), une à chaque bout, ou aucune (un simple trait droit). */
export type Pointe = "simple" | "double" | "aucune";
/** Formes toutes faites (demandé par l'utilisateur : « des étoiles ou autre chose ») ; « cercle » se dessine en tirant, comme un cadre. */
export type Forme = "etoile" | "coche" | "croix" | "cercle" | "coeur";
export const FORMES: Forme[] = ["etoile", "coche", "croix", "cercle", "coeur"];
/** Clé : numéro de page à partir de 1 (comme `here().page()` dans Typst). */
export interface Layer { version: 1; pages: Record<string, Ann[]> }

export const emptyLayer = (): Layer => ({ version: 1, pages: {} });
export const COLORS = ["#e11d48", "#2563eb", "#16a34a", "#facc15", "#111827", "#ffffff"] as const;
export const ANNOTATIONS_TYP = "annotations/annotations.typ";
export const ANNOTATIONS_JSON = "annotations/annotations.json";
/** Avant la 0.6.1, à la racine du projet : toujours compris, rangés dans le dossier quand on garde des annotations. */
export const OLD_ANNOTATIONS_TYP = "annotations.typ";
export const OLD_ANNOTATIONS_JSON = "annotations.json";
/** Le projet a un calque gardé (dans son dossier, ou encore à la racine). */
export const isLayerFile = (path: string) => path === ANNOTATIONS_TYP || path === OLD_ANNOTATIONS_TYP;

let next = 0;
export const newId = () => `a${Date.now().toString(36)}${(next++).toString(36)}`;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pt = (v: unknown): v is Pt => Array.isArray(v) && v.length === 2 && num(v[0]) && num(v[1]);
const color = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
const r1 = (x: number) => Math.round(x * 10) / 10;

/** Une annotation lue d'un fichier ou d'une autre fenêtre : vérifiée, ou `null` si elle est abîmée. */
export function checkAnn(v: unknown): Ann | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const id = typeof o.id === "string" && o.id ? o.id : newId();
  const c = color(o.couleur, "#e11d48");
  const e = num(o.epaisseur) && o.epaisseur > 0 ? o.epaisseur : 3;
  switch (o.type) {
    case "trait": {
      if (!Array.isArray(o.points)) return null;
      const points = o.points.filter(pt);
      if (!points.length) return null;
      return { id, type: "trait", points, couleur: c, epaisseur: e, ...(num(o.opacite) ? { opacite: Math.min(1, Math.max(0.05, o.opacite)) } : {}) };
    }
    case "fleche": return pt(o.de) && pt(o.a)
      ? { id, type: "fleche", de: o.de, a: o.a, couleur: c, epaisseur: e, ...(o.pointe === "double" || o.pointe === "aucune" ? { pointe: o.pointe } : {}) } : null;
    case "forme": return FORMES.includes(o.forme as Forme) && num(o.x) && num(o.y) && num(o.l) && num(o.h) && o.l > 0 && o.h > 0
      ? { id, type: "forme", forme: o.forme as Forme, x: o.x, y: o.y, l: o.l, h: o.h, couleur: c, epaisseur: e } : null;
    case "cadre": return num(o.x) && num(o.y) && num(o.l) && num(o.h) ? { id, type: "cadre", x: o.x, y: o.y, l: o.l, h: o.h, couleur: c, epaisseur: e } : null;
    case "texte": return num(o.x) && num(o.y) && typeof o.texte === "string" && o.texte ? { id, type: "texte", x: o.x, y: o.y, texte: o.texte, couleur: c, taille: num(o.taille) && o.taille > 0 ? o.taille : 14 } : null;
    case "typst": return num(o.x) && num(o.y) && typeof o.code === "string" && o.code.trim()
      ? { id, type: "typst", x: o.x, y: o.y, code: o.code, ...(num(o.l) && o.l > 4 ? { l: o.l } : {}), ...(num(o.taille) && o.taille >= 2 && o.taille <= 400 ? { taille: o.taille } : {}), ...(o.fixe === true ? { fixe: true } : {}) }
      : null;
    default: return null;
  }
}

/** Contenu de `annotations.json` (abîmé : calque vide, rien n'est perdu sur le disque tant qu'on ne réécrit pas). */
export function parseLayer(json: string | null | undefined): Layer {
  if (!json) return emptyLayer();
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return emptyLayer(); }
  const pages = (raw as { pages?: unknown })?.pages;
  const out = emptyLayer();
  if (!pages || typeof pages !== "object") return out;
  for (const [k, list] of Object.entries(pages as Record<string, unknown>)) {
    if (!/^[1-9]\d*$/.test(k) || !Array.isArray(list)) continue;
    const anns = list.map(checkAnn).filter((a): a is Ann => !!a);
    if (anns.length) out.pages[k] = anns;
  }
  return out;
}

/** Texte de `annotations.json` : sans les identifiants (inutiles au dessin), nombres arrondis au dixième de point. */
export function layerJson(layer: Layer): string {
  const pages: Record<string, unknown[]> = {};
  for (const k of Object.keys(layer.pages).sort((a, b) => +a - +b)) {
    const list = layer.pages[k]!;
    if (!list.length) continue;
    pages[k] = list.map(({ id: _id, ...a }) => JSON.parse(JSON.stringify(a, (_k, v) => (typeof v === "number" ? r1(v) : v))));
  }
  return JSON.stringify({ version: 1, pages }, null, 2) + "\n";
}

export const isEmpty = (l: Layer) => Object.values(l.pages).every((x) => !x.length);
export const count = (l: Layer) => Object.values(l.pages).reduce((s, x) => s + x.length, 0);
export const onPage = (l: Layer, page: number) => l.pages[String(page)] ?? [];

export function withAnn(l: Layer, page: number, a: Ann): Layer {
  return { ...l, pages: { ...l.pages, [String(page)]: [...onPage(l, page), a] } };
}
export function withoutAnn(l: Layer, page: number, id: string): Layer {
  return { ...l, pages: { ...l.pages, [String(page)]: onPage(l, page).filter((a) => a.id !== id) } };
}
export function replaceAnn(l: Layer, page: number, a: Ann): Layer {
  return { ...l, pages: { ...l.pages, [String(page)]: onPage(l, page).map((x) => (x.id === a.id ? a : x)) } };
}
export const clearPage = (l: Layer, page: number): Layer => ({ ...l, pages: { ...l.pages, [String(page)]: [] } });

/** L'annotation déplacée de (dx, dy) points. */
export function moved(a: Ann, dx: number, dy: number): Ann {
  switch (a.type) {
    case "trait": return { ...a, points: a.points.map(([x, y]) => [x + dx, y + dy] as Pt) };
    case "fleche": return { ...a, de: [a.de[0] + dx, a.de[1] + dy], a: [a.a[0] + dx, a.a[1] + dy] };
    default: return { ...a, x: a.x + dx, y: a.y + dy };
  }
}

export interface Box { x: number; y: number; w: number; h: number }
/** Rectangle qui contient l'annotation (`size` : taille connue d'une étiquette ou d'un encadré Typst, mesurée à l'écran). */
export function bounds(a: Ann, size?: { w: number; h: number }): Box {
  const pts = (ps: Pt[], pad: number) => {
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
  };
  switch (a.type) {
    case "trait": return pts(a.points, a.epaisseur / 2);
    case "fleche": return pts([a.de, a.a], a.epaisseur * 2 + 4);
    case "cadre": case "forme": return { x: Math.min(a.x, a.x + a.l), y: Math.min(a.y, a.y + a.h), w: Math.abs(a.l), h: Math.abs(a.h) };
    case "texte": return { x: a.x, y: a.y, w: size?.w ?? a.texte.length * a.taille * 0.62 + 12, h: size?.h ?? a.taille * 1.4 + 8 };
    case "typst": return { x: a.x, y: a.y, w: size?.w ?? a.l ?? 120, h: size?.h ?? 40 };
  }
}

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
};

/** Annotation sous le point (la plus haute d'abord), à `tol` points près ; `null` : aucune. */
export function hit(list: Ann[], p: Pt, tol = 6, sizes: Record<string, { w: number; h: number }> = {}): Ann | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const a = list[i]!;
    if (a.type === "trait") {
      const ps = a.points;
      const d = ps.length === 1 ? Math.hypot(p[0] - ps[0]![0], p[1] - ps[0]![1]) : Math.min(...ps.slice(1).map((q, k) => segDist(p, ps[k]!, q)));
      if (d <= tol + a.epaisseur / 2) return a;
    } else if (a.type === "fleche") {
      if (segDist(p, a.de, a.a) <= tol + a.epaisseur) return a;
    } else if (a.type === "cadre") {
      const b = bounds(a);
      const inside = (m: number) => p[0] >= b.x - m && p[0] <= b.x + b.w + m && p[1] >= b.y - m && p[1] <= b.y + b.h + m;
      if (inside(tol + a.epaisseur) && !inside(-(tol + a.epaisseur))) return a; // sur le bord seulement : l'intérieur reste cliquable
    } else {
      const b = bounds(a, sizes[a.id]);
      if (p[0] >= b.x - tol && p[0] <= b.x + b.w + tol && p[1] >= b.y - tol && p[1] <= b.y + b.h + tol) return a;
    }
  }
  return null;
}

/** Tracé à main levée allégé (Ramer-Douglas-Peucker) : moins de points dans le fichier, même dessin à `tol` près. */
export function simplify(points: Pt[], tol = 0.6): Pt[] {
  if (points.length < 3) return points.map(([x, y]) => [r1(x), r1(y)] as Pt);
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let far = -1, best = tol;
    for (let k = s + 1; k < e; k++) {
      const d = segDist(points[k]!, points[s]!, points[e]!);
      if (d > best) { best = d; far = k; }
    }
    if (far >= 0) { keep[far] = true; stack.push([s, far], [far, e]); }
  }
  return points.filter((_, k) => keep[k]).map(([x, y]) => [r1(x), r1(y)] as Pt);
}

const SET_LINE = "#set page(foreground: annotations) // calque d'annotations de Typhiv";

/** Le fichier utilise déjà le calque. */
export const usesLayer = (text: string) => /#import\s+"(?:\/|(?:\.\.?\/)+)?(?:annotations\/)?annotations\.typ"/.test(text);

/** Fin (index après le « ) ») d'un appel qui commence à `open` (la parenthèse ouvrante), chaînes et commentaires compris. */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    const ch = text[k];
    if (ch === '"') { k++; while (k < text.length && text[k] !== '"') { if (text[k] === "\\") k++; k++; } continue; }
    if (ch === "/" && text[k + 1] === "/") { while (k < text.length && text[k] !== "\n") k++; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") { depth--; if (depth === 0) return k + 1; }
  }
  return -1;
}

/**
 * Ajoute le calque au fichier principal : l'import et `#set page(foreground: annotations)`, juste après le dernier `#set page(…)`
 * du début (sinon ses réglages de page passeraient après), sinon après les `#import` du début, sinon tout en haut.
 * Renvoie le changement à faire (`null` : déjà là).
 */
export function layerInsert(text: string, file = "main.typ"): { at: number; insert: string } | null {
  if (usesLayer(text)) return null;
  // Le calque est dans le dossier « annotations » du projet : un fichier principal rangé dans un sous-dossier l’importe depuis la racine
  // (sinon Typst le cherchait à côté de lui, et le calque gardé n’apparaissait pas).
  const path = /[\\/]/.test(file) ? `/${ANNOTATIONS_TYP}` : ANNOTATIONS_TYP;
  const block = `#import "${path}": annotations\n${SET_LINE}\n`;
  const lineEnd = (k: number) => { const n = text.indexOf("\n", k); return n < 0 ? text.length : n + 1; };
  let at = -1;
  const re = /^#set page\(/gm;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = closing(text, m.index + m[0].length - 1);
    if (end < 0) break;
    at = lineEnd(end);
  }
  if (at < 0) {
    const imports = /^(?:#import[^\n]*\n|\s*\n|\/\/[^\n]*\n)*/.exec(text);
    at = imports && /#import/.test(imports[0]) ? imports[0].length : 0;
  }
  const before = at > 0 && text[at - 1] !== "\n" ? "\n" : "";
  return { at, insert: before + block };
}

/** Le fichier importe déjà diapo.typ. */
export const usesDiapo = (text: string) => /#import\s+"\/?diapo\.typ"/.test(text);
/**
 * Ajoute `#import "diapo.typ": *` tout en haut, après les autres imports (`null` : déjà là). Un fichier rangé dans un
 * sous-dossier l'importe depuis la racine du projet (`"/diapo.typ"`).
 */
export function diapoInsert(text: string, file = "main.typ"): { at: number; insert: string } | null {
  if (usesDiapo(text)) return null;
  const imports = /^(?:\/\/[^\n]*\n)*(?:#import[^\n]*\n)*/.exec(text);
  const path = /[\\/]/.test(file) ? "/diapo.typ" : "diapo.typ";
  return { at: imports ? imports[0].length : 0, insert: `#import "${path}": *\n` };
}

// ── Retoucher une annotation posée (demandé par l'utilisateur, 21.12.2026) : poignées pour l'agrandir ou la réorienter.
/** Poignée : bout d'une flèche (`de`, `a`), coin (`nw`, `ne`, `sw`, `se`) ou bord droit (`e`, largeur d'un encadré Typst). */
export type Handle = "de" | "a" | "nw" | "ne" | "sw" | "se" | "e";

/** Taille du texte d'un encadré Typst quand elle n'est pas donnée (même valeur dans slides.rs et calque.typ). */
export const TYPST_SIZE = 14;

/** Poignées montrées sur l'annotation choisie. */
export function handles(a: Ann, size?: { w: number; h: number }): { h: Handle; p: Pt }[] {
  if (a.type === "fleche") return [{ h: "de", p: a.de }, { h: "a", p: a.a }];
  const b = a.type === "trait" ? bounds({ ...a, epaisseur: 0 }) : bounds(a, size);
  if (a.type === "cadre" || a.type === "forme") return [{ h: "nw", p: [b.x, b.y] }, { h: "ne", p: [b.x + b.w, b.y] }, { h: "sw", p: [b.x, b.y + b.h] }, { h: "se", p: [b.x + b.w, b.y + b.h] }];
  if (a.type === "typst") return [{ h: "e", p: [b.x + b.w, b.y + b.h / 2] }, { h: "se", p: [b.x + b.w, b.y + b.h] }];
  return [{ h: "se", p: [b.x + b.w, b.y + b.h] }]; // trait, étiquette : agrandir depuis le coin
}

/** Poignée de `a` sous le point, à `tol` points près (`null` : aucune). */
export function handleAt(a: Ann, p: Pt, tol: number, size?: { w: number; h: number }): Handle | null {
  let best: Handle | null = null, d = tol;
  for (const x of handles(a, size)) {
    const k = Math.hypot(p[0] - x.p[0], p[1] - x.p[1]);
    if (k <= d) { d = k; best = x.h; }
  }
  return best;
}

/**
 * L'annotation `a` dont la poignée `h` est tirée jusqu'au point `p`. Flèche : le bout suit. Cadre : le coin suit, le coin
 * opposé reste. Trait et étiquette : agrandis ou réduits sans être déformés, le coin en haut à gauche reste. Encadré Typst :
 * sa largeur, et la taille de son texte dans la même proportion, sauf si elle est verrouillée (`fixe`). Jamais plus petit que 4 points (6 pour un texte, 20 pour un encadré).
 */
export function resized(a: Ann, h: Handle, p: Pt, size?: { w: number; h: number }): Ann {
  switch (a.type) {
    case "fleche": return h === "de" ? { ...a, de: p } : h === "a" ? { ...a, a: p } : a;
    case "cadre": case "forme": {
      const b = bounds(a);
      const fx = h === "nw" || h === "sw" ? b.x + b.w : b.x, fy = h === "nw" || h === "ne" ? b.y + b.h : b.y; // coin qui reste
      const x0 = Math.min(fx, p[0]), y0 = Math.min(fy, p[1]);
      return { ...a, x: x0, y: y0, l: Math.max(4, Math.abs(p[0] - fx)), h: Math.max(4, Math.abs(p[1] - fy)) };
    }
    case "typst": {
      if (h !== "e" && h !== "se") return a;
      // Largeur nouvelle ; le texte grandit avec l'encadré (même mise en page, plus grande), sauf taille verrouillée : il se replace.
      const w0 = a.l ?? size?.w ?? 120, w = Math.max(20, p[0] - a.x);
      if (a.fixe) return { ...a, l: w };
      const taille = Math.min(400, Math.max(4, Math.round((a.taille ?? TYPST_SIZE) * (w / w0) * 10) / 10));
      return { ...a, l: w, taille };
    }
    case "texte": {
      const b = bounds(a, size);
      const k = Math.max(0.1, (p[1] - b.y) / b.h);
      return { ...a, taille: Math.max(6, Math.round(a.taille * k * 10) / 10) };
    }
    case "trait": {
      const b = bounds({ ...a, epaisseur: 0 });
      const span = Math.hypot(b.w, b.h);
      if (!span) return a;
      const k = Math.max(4 / span, Math.hypot(p[0] - b.x, p[1] - b.y) / span);
      return { ...a, points: a.points.map(([x, y]) => [b.x + (x - b.x) * k, b.y + (y - b.y) * k] as Pt) };
    }
  }
}

/** Annotation qui a une couleur (tout sauf l'encadré Typst, dont la couleur est dans son code). */
export const recolored = (a: Ann, couleur: string): Ann => (a.type === "typst" || a.couleur === couleur ? a : { ...a, couleur });

// ── Dessin des flèches et des formes : mêmes calculs à l'écran (AnnotationLayer.tsx) et dans le calque Typst (calque.typ).

/** Pointe en « flèche de navire » : bout, aile gauche, encoche, aile droite. Plus fine que l'ancien triangle. */
export function arrowGeom(a: Extract<Ann, { type: "fleche" }>): { line: [Pt, Pt]; heads: Pt[][] } {
  const [x1, y1] = a.de, [x2, y2] = a.a;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const L = Math.min(3.5 * a.epaisseur + 10, len * 0.45), W = L * 0.42;
  const head = (tx: number, ty: number, dx: number, dy: number): { poly: Pt[]; notch: Pt } => {
    const bx = tx - dx * L, by = ty - dy * L;
    return { poly: [[tx, ty], [bx - dy * W, by + dx * W], [tx - dx * L * 0.7, ty - dy * L * 0.7], [bx + dy * W, by - dx * W]], notch: [tx - dx * L * 0.7, ty - dy * L * 0.7] };
  };
  const p = a.pointe ?? "simple";
  if (p === "aucune") return { line: [a.de, a.a], heads: [] };
  const end = head(x2, y2, ux, uy);
  if (p === "simple") return { line: [a.de, end.notch], heads: [end.poly] };
  const start = head(x1, y1, -ux, -uy);
  return { line: [start.notch, end.notch], heads: [start.poly, end.poly] };
}

/** Points de l'étoile à cinq branches dans le rectangle (x, y, l, h). */
export function starPoints(x: number, y: number, l: number, h: number): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k < 10; k++) {
    const r = k % 2 ? 0.2 : 0.5, ang = -Math.PI / 2 + (k * Math.PI) / 5;
    out.push([x + l * (0.5 + r * Math.cos(ang)), y + h * (0.53 + r * Math.sin(ang))]);
  }
  return out;
}
/** Coche et croix : traits en coordonnées de 0 à 1 dans le rectangle de la forme. */
export const COCHE: Pt[] = [[0.08, 0.55], [0.38, 0.85], [0.92, 0.15]];
export const CROIX: [Pt, Pt][] = [[[0.15, 0.15], [0.85, 0.85]], [[0.85, 0.15], [0.15, 0.85]]];
/** Cœur : courbes de Bézier (départ, puis pour chaque morceau : contrôle 1, contrôle 2, arrivée), de 0 à 1. */
export const COEUR: { start: Pt; parts: [Pt, Pt, Pt][] } = {
  start: [0.5, 0.92],
  parts: [
    [[0.1, 0.65], [0, 0.4], [0.12, 0.2]],
    [[0.25, 0.02], [0.45, 0.08], [0.5, 0.25]],
    [[0.55, 0.08], [0.75, 0.02], [0.88, 0.2]],
    [[1, 0.4], [0.9, 0.65], [0.5, 0.92]],
  ],
};
/** Épaisseur du trait d'une coche ou d'une croix : suit la taille de la forme. */
export const formeStroke = (a: { l: number; h: number; epaisseur: number }) => Math.max(a.epaisseur, Math.min(Math.abs(a.l), Math.abs(a.h)) * 0.14);
