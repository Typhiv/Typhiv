import { describe, expect, it } from "vitest";
import {
  arrowGeom, bounds, checkAnn, starPoints, handleAt, handles, recolored, resized, clearPage, count, diapoInsert, emptyLayer, hit, isEmpty, layerInsert, layerJson, moved, onPage, parseLayer,
  replaceAnn, simplify, usesLayer, withAnn, withoutAnn, type Ann, type Pt,
} from "./annotations";

const trait: Ann = { id: "t", type: "trait", points: [[0, 0], [10, 0], [20, 0]], couleur: "#e11d48", epaisseur: 2 };
const fleche: Ann = { id: "f", type: "fleche", de: [0, 50], a: [100, 50], couleur: "#2563eb", epaisseur: 3 };
const cadre: Ann = { id: "c", type: "cadre", x: 10, y: 100, l: 80, h: 40, couleur: "#16a34a", epaisseur: 2 };
const texte: Ann = { id: "x", type: "texte", x: 200, y: 10, texte: "Important", couleur: "#e11d48", taille: 14 };
const typst: Ann = { id: "y", type: "typst", x: 200, y: 100, code: "#warning-box[Ici]" };

describe("calque : lire et écrire annotations.json", () => {
  it("aller-retour : mêmes annotations, sans identifiants, nombres arrondis", () => {
    let l = emptyLayer();
    for (const a of [trait, fleche, cadre, texte, typst]) l = withAnn(l, 2, a);
    l = withAnn(l, 1, { ...trait, id: "t2", points: [[1.23456, 2.98765]] });
    const json = layerJson(l);
    expect(json).not.toContain('"id"');
    expect(json).toContain("1.2");
    expect(json).not.toContain("1.23456");
    expect(Object.keys(JSON.parse(json).pages)).toEqual(["1", "2"]);
    const back = parseLayer(json);
    expect(count(back)).toBe(6);
    expect(onPage(back, 2).map((a) => a.type)).toEqual(["trait", "fleche", "cadre", "texte", "typst"]);
    expect(onPage(back, 2)[4]).toMatchObject({ code: "#warning-box[Ici]" });
  });
  it("fichier abîmé ou étrange : calque vide ou annotations abîmées laissées de côté, jamais d'erreur", () => {
    for (const bad of [null, "", "pas du json", "[]", '{"pages": 3}', '{"pages": {"0": [], "x": [], "-1": []}}']) expect(isEmpty(parseLayer(bad))).toBe(true);
    const l = parseLayer(JSON.stringify({ pages: { "3": [{ type: "trait", points: [] }, { type: "inconnu" }, { type: "cadre", x: 1, y: 2, l: 3, h: "4" }, { type: "texte", x: 0, y: 0, texte: "" }, { ...cadre, couleur: "rouge" }] } }));
    expect(onPage(l, 3)).toHaveLength(1);
    expect(onPage(l, 3)[0]).toMatchObject({ type: "cadre", couleur: "#e11d48" });
  });
  it("checkAnn garde les opacités raisonnables et refuse un encadré Typst vide", () => {
    expect(checkAnn({ ...trait, opacite: 7 })).toMatchObject({ opacite: 1 });
    expect(checkAnn({ ...typst, code: "   " })).toBeNull();
    expect(checkAnn("x")).toBeNull();
  });
  it("ajouter, remplacer, enlever, effacer une page", () => {
    let l = withAnn(withAnn(emptyLayer(), 1, trait), 1, cadre);
    l = replaceAnn(l, 1, { ...cadre, l: 10 });
    expect(onPage(l, 1)[1]).toMatchObject({ l: 10 });
    l = withoutAnn(l, 1, "t");
    expect(onPage(l, 1).map((a) => a.id)).toEqual(["c"]);
    expect(isEmpty(clearPage(l, 1))).toBe(true);
  });
});

describe("toucher, déplacer, alléger", () => {
  it("on attrape le trait, la flèche et le bord du cadre, pas l'intérieur du cadre", () => {
    const list = [trait, fleche, cadre, texte, typst];
    expect(hit(list, [15, 1])?.id).toBe("t");
    expect(hit(list, [50, 52])?.id).toBe("f");
    expect(hit(list, [10, 120])?.id).toBe("c");
    expect(hit(list, [50, 120])).toBeNull();
    expect(hit(list, [210, 15])?.id).toBe("x");
    expect(hit(list, [205, 105], 6, { y: { w: 100, h: 30 } })?.id).toBe("y");
    expect(hit(list, [500, 500])).toBeNull();
  });
  it("la plus haute d'abord", () => {
    const top = { ...cadre, id: "haut" };
    expect(hit([cadre, top], [10, 120])?.id).toBe("haut");
  });
  it("déplacer garde la forme", () => {
    expect(moved(trait, 5, 5)).toMatchObject({ points: [[5, 5], [15, 5], [25, 5]] });
    expect(moved(fleche, 1, 2)).toMatchObject({ de: [1, 52], a: [101, 52] });
    expect(moved(cadre, -10, 0)).toMatchObject({ x: 0, y: 100, l: 80 });
    expect(bounds(cadre)).toEqual({ x: 10, y: 100, w: 80, h: 40 });
  });
  it("un tracé à main levée garde ses angles et perd les points inutiles", () => {
    const line: Pt[] = Array.from({ length: 50 }, (_, k) => [k, 0.01 * (k % 2)] as Pt);
    expect(simplify(line)).toEqual([[0, 0], [49, 0]]);
    const corner: Pt[] = [...Array.from({ length: 20 }, (_, k) => [k, 0] as Pt), ...Array.from({ length: 20 }, (_, k) => [20, k] as Pt)];
    const s = simplify(corner);
    expect(s.length).toBeLessThanOrEqual(4);
    expect(s).toContainEqual([20, 0]);
  });
});

describe("ajouter le calque au fichier principal", () => {
  const apply = (text: string) => { const i = layerInsert(text); return i ? text.slice(0, i.at) + i.insert + text.slice(i.at) : text; };
  it("juste après le dernier #set page(…) (sur plusieurs lignes, avec parenthèses et chaînes dedans)", () => {
    const src = '#let x = 1\n#set page(\n  paper: "presentation-16-9",\n  footer: context [a (b) ")"],\n)\n#set text(size: 22pt)\n= Titre\n';
    const out = apply(src);
    expect(out).toBe('#let x = 1\n#set page(\n  paper: "presentation-16-9",\n  footer: context [a (b) ")"],\n)\n#import "annotations/annotations.typ": annotations\n#set page(foreground: annotations) // calque d\'annotations de Typhiv\n#set text(size: 22pt)\n= Titre\n');
    expect(usesLayer(out)).toBe(true);
    expect(apply(out)).toBe(out);
  });
  it("sans #set page : après les imports du début, sinon tout en haut", () => {
    expect(apply('#import "@preview/x:1.0.0": *\n\nTexte')).toMatch(/^#import "@preview\/x:1.0.0": \*\n\n#import "annotations\/annotations.typ"/);
    expect(apply("Texte")).toMatch(/^#import "annotations\/annotations.typ": annotations\n#set page\(foreground: annotations\)/);
    expect(apply("#set page(margin: 1cm)")).toBe('#set page(margin: 1cm)\n#import "annotations/annotations.typ": annotations\n#set page(foreground: annotations) // calque d\'annotations de Typhiv\n');
  });
  it("diapo.typ : importé une fois, depuis la racine pour un fichier rangé dans un dossier", () => {
    expect(diapoInsert("// titre\n#import \"a.typ\": *\nTexte")).toEqual({ at: 28, insert: '#import "diapo.typ": *\n' });
    expect(diapoInsert("Texte", "chapitres/intro.typ")?.insert).toBe('#import "/diapo.typ": *\n');
    expect(diapoInsert('#import "/diapo.typ": *\nTexte')).toBeNull();
  });
});

describe("retoucher une annotation (poignées)", () => {
  it("flèche : chaque bout se tire seul", () => {
    const f: Ann = { id: "f", type: "fleche", de: [10, 10], a: [100, 50], couleur: "#e11d48", epaisseur: 3 };
    expect(handleAt(f, [99, 51], 6)).toBe("a");
    expect(handleAt(f, [11, 9], 6)).toBe("de");
    expect(handleAt(f, [50, 30], 6)).toBeNull();
    expect(resized(f, "a", [200, 80])).toMatchObject({ de: [10, 10], a: [200, 80] });
    expect(resized(f, "de", [0, 0])).toMatchObject({ de: [0, 0], a: [100, 50] });
  });
  it("cadre : le coin tiré suit, le coin opposé reste, même en passant de l'autre côté", () => {
    const c: Ann = { id: "c", type: "cadre", x: 10, y: 20, l: 100, h: 50, couleur: "#e11d48", epaisseur: 2 };
    expect(handles(c).map((x) => x.h)).toEqual(["nw", "ne", "sw", "se"]);
    expect(resized(c, "se", [210, 120])).toMatchObject({ x: 10, y: 20, l: 200, h: 100 });
    expect(resized(c, "nw", [0, 0])).toMatchObject({ x: 0, y: 0, l: 110, h: 70 });
    // bottom-right corner dragged above and to the left of the top-left corner: the frame flips, without a negative
    // size
    expect(resized(c, "se", [0, 0])).toMatchObject({ x: 0, y: 0, l: 10, h: 20 });
    // never smaller than 4 points
    expect(resized(c, "se", [10, 20])).toMatchObject({ l: 4, h: 4 });
  });
  it("trait : agrandi sans être déformé depuis le coin en haut à gauche", () => {
    const t: Ann = { id: "t", type: "trait", points: [[10, 10], [30, 10], [30, 20]], couleur: "#e11d48", epaisseur: 2 };
    const r = resized(t, "se", [50, 30]) as Extract<Ann, { type: "trait" }>;
    expect(r.points).toEqual([[10, 10], [50, 10], [50, 30]]);
    expect(handles(t)).toEqual([{ h: "se", p: [30, 20] }]);
  });
  it("étiquette : la taille du texte suit la poignée ; encadré Typst : la largeur", () => {
    const e: Ann = { id: "e", type: "texte", x: 0, y: 0, texte: "Important", couleur: "#e11d48", taille: 20 };
    const h = bounds(e).h;
    expect((resized(e, "se", [0, h * 2]) as Extract<Ann, { type: "texte" }>).taille).toBe(40);
    expect((resized(e, "se", [0, -50]) as Extract<Ann, { type: "texte" }>).taille).toBe(6);
    const b: Ann = { id: "b", type: "typst", x: 100, y: 50, code: "#info-box[x]" };
    expect(handles(b, { w: 80, h: 30 })).toEqual([{ h: "e", p: [180, 65] }, { h: "se", p: [180, 80] }]);
    expect(resized(b, "e", [300, 0])).toMatchObject({ l: 200, x: 100, y: 50 });
    expect(resized(b, "e", [90, 0])).toMatchObject({ l: 20 });
  });
  it("changer de couleur : pas l'encadré Typst (sa couleur est dans son code)", () => {
    const c: Ann = { id: "c", type: "cadre", x: 0, y: 0, l: 9, h: 9, couleur: "#e11d48", epaisseur: 2 };
    expect(recolored(c, "#2563eb")).toMatchObject({ couleur: "#2563eb" });
    const b: Ann = { id: "b", type: "typst", x: 0, y: 0, code: "x" };
    expect(recolored(b, "#2563eb")).toBe(b);
  });
});

describe("calque et fichier principal rangé dans un sous-dossier", () => {
  it("l'import part de la racine du projet, là où est le dossier annotations", () => {
    const i = layerInsert("#set page(width: 10cm)\n= A\n", "chapitres/main.typ")!;
    expect(i.insert).toContain('#import "/annotations/annotations.typ": annotations');
    expect(layerInsert("#set page(width: 10cm)\n", "main.typ")!.insert).toContain('#import "annotations/annotations.typ": annotations');
    expect(usesLayer('#import "/annotations.typ": annotations')).toBe(true);
    expect(layerInsert('#import "/annotations.typ": annotations\n', "a/b.typ")).toBeNull();
    for (const p of ["annotations/annotations.typ", "/annotations/annotations.typ", "annotations.typ", "../annotations/annotations.typ", "./annotations.typ"]) expect(usesLayer(`#import "${p}": annotations`)).toBe(true);
    expect(usesLayer('#import "mes-annotations.typ": annotations')).toBe(false);
  });
});

describe("flèches et formes", () => {
  const f = (pointe?: "simple" | "double" | "aucune"): Extract<Ann, { type: "fleche" }> => ({ id: "f", type: "fleche", de: [0, 0], a: [100, 0], couleur: "#e11d48", epaisseur: 3, ...(pointe ? { pointe } : {}) });
  it("une pointe : le trait s'arrête dans l'encoche (il ne dépasse pas du bout), la pointe finit au bout", () => {
    const g = arrowGeom(f());
    expect(g.heads).toHaveLength(1);
    expect(g.heads[0]![0]).toEqual([100, 0]);
    expect(g.line[0]).toEqual([0, 0]);
    expect(g.line[1][0]).toBeLessThan(100);
    expect(g.line[1][0]).toBeGreaterThan(80);
    // tip symmetrical on both sides of the line
    expect(g.heads[0]![1][1]).toBeCloseTo(-g.heads[0]![3][1]);
  });
  it("deux pointes, ou aucune ; une flèche très courte garde une pointe plus petite qu'elle", () => {
    expect(arrowGeom(f("double")).heads).toHaveLength(2);
    expect(arrowGeom(f("double")).line[0][0]).toBeGreaterThan(0);
    expect(arrowGeom(f("aucune"))).toEqual({ line: [[0, 0], [100, 0]], heads: [] });
    const court = arrowGeom({ ...f(), a: [10, 0] });
    expect(court.heads[0]![1][0]).toBeGreaterThanOrEqual(5);
  });
  it("étoile : dix points dans son rectangle", () => {
    const p = starPoints(10, 20, 40, 40);
    expect(p).toHaveLength(10);
    for (const [x, y] of p) { expect(x).toBeGreaterThanOrEqual(10); expect(x).toBeLessThanOrEqual(50); expect(y).toBeGreaterThanOrEqual(20); expect(y).toBeLessThanOrEqual(60); }
  });
  it("lues d'un fichier : forme connue gardée, forme inconnue ou sans taille écartée ; pointe inconnue : une pointe", () => {
    expect(checkAnn({ type: "forme", forme: "coeur", x: 1, y: 2, l: 30, h: 30 })).toMatchObject({ type: "forme", forme: "coeur", couleur: "#e11d48" });
    expect(checkAnn({ type: "forme", forme: "licorne", x: 1, y: 2, l: 30, h: 30 })).toBeNull();
    expect(checkAnn({ type: "forme", forme: "etoile", x: 1, y: 2, l: 0, h: 30 })).toBeNull();
    expect(checkAnn({ type: "fleche", de: [0, 0], a: [1, 1], pointe: "double" })).toMatchObject({ pointe: "double" });
    expect(checkAnn({ type: "fleche", de: [0, 0], a: [1, 1], pointe: "zigzag" })).not.toHaveProperty("pointe");
  });
  it("une forme se déplace, s'agrandit par ses coins et se touche partout à l'intérieur", () => {
    const e: Ann = { id: "e", type: "forme", forme: "etoile", x: 10, y: 10, l: 40, h: 40, couleur: "#e11d48", epaisseur: 3 };
    expect(moved(e, 5, 5)).toMatchObject({ x: 15, y: 15 });
    expect(resized(e, "se", [90, 90])).toMatchObject({ x: 10, y: 10, l: 80, h: 80 });
    expect(hit([e], [30, 30])).toBe(e);
  });
});

describe("encadré Typst : taille du texte et largeur", () => {
  const box: Ann = { id: "b", type: "typst", x: 10, y: 10, l: 100, code: "#info-box[Info]" };
  it("agrandi : le texte grandit avec l'encadré", () => {
    expect(resized(box, "e", [210, 0])).toMatchObject({ l: 200, taille: 28 });
    expect(resized(box, "se", [60, 999])).toMatchObject({ l: 50, taille: 7 });
  });
  it("taille verrouillée : seule la largeur change, le texte se replace", () => {
    const r = resized({ ...box, fixe: true, taille: 20 }, "e", [210, 0]);
    expect(r).toMatchObject({ l: 200, taille: 20, fixe: true });
  });
  it("sans largeur donnée : part de la largeur dessinée", () => {
    const { l: _, ...auto } = box as Extract<Ann, { type: "typst" }>;
    expect(resized(auto, "e", [70, 0], { w: 30, h: 20 })).toMatchObject({ l: 60, taille: 28 });
  });
  it("deux poignées : côté et coin", () => {
    expect(handles(box, { w: 100, h: 40 }).map((h) => h.h)).toEqual(["e", "se"]);
  });
  it("lu d'un fichier : taille et verrou gardés s'ils sont valables", () => {
    expect(checkAnn({ type: "typst", x: 1, y: 2, code: "a", taille: 22, fixe: true })).toMatchObject({ taille: 22, fixe: true });
    const bad = checkAnn({ type: "typst", x: 1, y: 2, code: "a", taille: 9999, fixe: "oui" });
    expect(bad).not.toHaveProperty("taille");
    expect(bad).not.toHaveProperty("fixe");
  });
});
