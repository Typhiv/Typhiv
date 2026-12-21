import { describe, expect, it } from "vitest";
import { notesAt, position, positionLabel, presentKey, slideAt, slideJump, slidesOf } from "./slides";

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
    expect(presentKey("x")).toBeNull();
  });
});
