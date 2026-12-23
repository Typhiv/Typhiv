import { describe, expect, it } from "vitest";
import { bracketsOk, noteAtPage, notesAt, position, positionLabel, positionText, presentKey, replaceNote, slideAt, slideJump, slidesOf, timeState } from "./slides";

// 6 pages : titre, une diapositive en 3 étapes (groupe 1), une en 2 étapes (groupe 2), fin.
const pages = [{}, { group: 1 }, { group: 1, notes: "Note étape 2" }, { group: 1 }, { group: 2 }, { group: 2 }].map((p, i) => ({ ...p, i }));
const withEnd: { group?: number; notes?: string }[] = [...pages, { notes: "Fin" }];

describe("pages → diapositives", () => {
  it("les étapes d'une même diapositive ne comptent qu'une fois", () => {
    expect(slidesOf(withEnd)).toEqual([{ first: 0, last: 0 }, { first: 1, last: 3 }, { first: 4, last: 5 }, { first: 6, last: 6 }]);
  });
  it("sans étapes : une page = une diapositive ; deux groupes égaux séparés ne se collent pas", () => {
    expect(slidesOf([{}, {}, {}])).toHaveLength(3);
    expect(slidesOf([{ group: 5 }, {}, { group: 5 }])).toHaveLength(3);
    expect(slidesOf([])).toEqual([]);
  });
  it("position « 2 / 4 · 3/3 »", () => {
    const s = slidesOf(withEnd);
    expect(positionLabel(s, 0)).toBe("1 / 4");
    expect(positionLabel(s, 3)).toBe("2 / 4 · 3/3");
    expect(position(s, 4)).toEqual({ slide: 3, slides: 4, step: 1, steps: 2 });
    expect(slideAt(s, 99)).toBe(3);
  });
  it("aller à la diapositive suivante ou précédente (première étape / dernière étape)", () => {
    const s = slidesOf(withEnd);
    expect(slideJump(s, 0, 1)).toBe(1);
    expect(slideJump(s, 2, 1)).toBe(4);
    expect(slideJump(s, 5, -1)).toBe(3);
    expect(slideJump(s, 6, 1)).toBeNull();
    expect(slideJump(s, 0, -1)).toBeNull();
  });
  it("les notes d'une étape servent à toute la diapositive", () => {
    const s = slidesOf(withEnd);
    expect(notesAt(withEnd, s, 1)).toBe("Note étape 2");
    expect(notesAt(withEnd, s, 3)).toBe("Note étape 2");
    expect(notesAt(withEnd, s, 4)).toBe("");
    expect(notesAt(withEnd, s, 6)).toBe("Fin");
  });
  it("touches de la présentation", () => {
    expect(["ArrowRight", " ", "PageDown"].map(presentKey)).toEqual(["next", "next", "next"]);
    expect(presentKey("PageUp")).toBe("prev");
    expect([presentKey("b"), presentKey("B"), presentKey(".")]).toEqual(["black", "black", "black"]);
    expect([presentKey("w"), presentKey("g"), presentKey("l"), presentKey("d"), presentKey("Escape")]).toEqual(["white", "grid", "laser", "pen", "quit"]);
    expect([presentKey("k"), presentKey("K"), presentKey("m")]).toEqual(["play", "play", "mute"]);
    expect(presentKey("x")).toBeNull();
  });
});

describe("écran du présentateur : position en clair, notes à retoucher, durée prévue", () => {
  const pages = [{}, { group: 1 }, { group: 1 }, { group: 1 }, {}];
  const s = slidesOf(pages);
  it("dit ce que compte chaque nombre, et combien de clics restent", () => {
    expect(positionText(s, 0, 5)).toEqual({ slide: "Diapositive 1 sur 3", step: null, left: "Encore 4 clics avant la fin" });
    expect(positionText(s, 2, 5)).toEqual({ slide: "Diapositive 2 sur 3", step: "Étape 2 sur 3", left: "Encore 2 clics avant la fin" });
    expect(positionText(s, 3, 5).left).toBe("Encore 1 clic avant la fin");
    expect(positionText(s, 4, 5).left).toBe("Dernière page");
  });
  it("la note retouchable est celle qui est montrée (aussi depuis une autre étape)", () => {
    const at = { file: "main.typ", from: 3, to: 8, text: "Salut" };
    const p = [{}, { group: 1, notes: "Salut", noteAt: at }, { group: 1 }, {}];
    const sl = slidesOf(p);
    expect(noteAtPage(p, sl, 2)).toBe(at);
    expect(noteAtPage(p, sl, 0)).toBeNull();
    expect(noteAtPage([{ notes: "x" }], slidesOf([{}]), 0)).toBeNull(); // note sans endroit connu
  });
  it("crochets : équilibrés, ou protégés par une barre oblique", () => {
    expect(bracketsOk("Dire [vite] bonjour")).toBe(true);
    expect(bracketsOk("un \\] seul")).toBe(true);
    expect(bracketsOk("fermé ] trop tôt [")).toBe(false);
    expect(bracketsOk("ouvert [")).toBe(false);
  });
  it("le passage n'est remplacé que s'il n'a pas changé", () => {
    const text = "#notes[Salut]";
    expect(replaceNote(text, { from: 7, to: 12, text: "Salut" }, "Bonjour")).toEqual({ from: 7, to: 12, insert: "Bonjour" });
    expect(replaceNote("#notes[Salux]", { from: 7, to: 12, text: "Salut" }, "Bonjour")).toBeNull();
  });
  it("durée prévue : orange à la fin, rouge une fois dépassée", () => {
    expect(timeState(5 * 60_000, 0)).toBe("ok");
    expect(timeState(10 * 60_000, 20)).toBe("ok");
    expect(timeState(18.5 * 60_000, 20)).toBe("soon");
    expect(timeState(20 * 60_000, 20)).toBe("over");
    expect(timeState(4.6 * 60_000, 5)).toBe("soon"); // 10 % de 5 min = 30 s
    expect(timeState(4.4 * 60_000, 5)).toBe("ok");
  });
});
