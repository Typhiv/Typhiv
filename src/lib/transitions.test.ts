// Transitions: which effect, in which direction, and what moves between two steps.
import { expect, it } from "vitest";
import { changedAreas, EFFECTS, endOf, moveOf, startOf, transitionsOf } from "./transitions";

const W = 100, H = 100;
/** White page with black rectangles [x, y, w, h]. */
const page = (...boxes: [number, number, number, number][]) => {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px.fill(0, (j * W + i) * 4, (j * W + i) * 4 + 3);
  return px;
};

it("rien au départ, et un réglage inconnu ne casse rien", () => {
  expect(transitionsOf({})).toEqual({ slide: "none", step: "none" });
  expect(transitionsOf({ slideEffect: "wipe", stepEffect: "zoom" })).toEqual({ slide: "wipe", step: "zoom" });
  expect(transitionsOf({ slideEffect: true, stepEffect: "tourbillon" })).toEqual({ slide: "none", step: "none" });
});
it("l'effet des étapes entre deux étapes, celui des diapositives sinon, à l'envers en reculant", () => {
  const tr = { slide: "slide", step: "wipe" } as const, pages = [{}, { group: 1 }, { group: 1 }, { group: 2 }, {}, {}];
  expect(moveOf(tr, pages, 1, 2)).toEqual({ effect: "wipe", back: false, step: true });
  expect(moveOf(tr, pages, 2, 1)).toEqual({ effect: "wipe", back: true, step: true });
  expect(moveOf(tr, pages, 2, 3)).toEqual({ effect: "slide", back: false, step: false });
  expect(moveOf(tr, pages, 5, 4)).toEqual({ effect: "slide", back: true, step: false });
  for (const [a, b] of [[null, 0], [2, 2], [9, 0], [0, 9]] as const) expect(moveOf(tr, pages, a, b).effect).toBe("none");
});
it("l'effet propre à une diapositive passe avant celui de la présentation", () => {
  const tr = { slide: "slide", step: "wipe" } as const, pages = [{}, { enter: "zoom", reveal: "fade", group: 1 }, { enter: "zoom", reveal: "fade", group: 1 }, { enter: "none" }, { enter: "inconnu" }];
  expect([[0, 1], [1, 2], [2, 3], [3, 4]].map(([a, b]) => moveOf(tr, pages, a!, b!).effect)).toEqual(["zoom", "fade", "none", "none"]);
  // Going back undoes the arrival of the slide left.
  expect([[1, 0], [3, 2], [2, 1]].map(([a, b]) => moveOf(tr, pages, a!, b!).effect)).toEqual(["zoom", "none", "fade"]);
});
it("entre deux étapes, seul le point qui arrive bouge, pas le numéro de page", () => {
  const [a] = changedAreas(page([10, 20, 30, 4], [90, 95, 3, 2]), page([10, 20, 30, 4], [10, 40, 50, 6], [92, 95, 3, 2]), W, H);
  expect(a).toEqual({ x: 0.08, y: 0.38, w: 0.54, h: 0.1 });
  expect(changedAreas(page([10, 20, 30, 4], [90, 95, 3, 2]), page([10, 20, 30, 4], [10, 40, 50, 6], [92, 95, 3, 2]), W, H)).toHaveLength(1);
});
it("deux endroits éloignés bougent chacun de leur côté, et rien ne bouge si rien ne change", () => {
  expect(changedAreas(page(), page([0, 10, 5, 5], [60, 60, 40, 10]), W, H)).toHaveLength(2);
  expect(changedAreas(page([1, 1, 9, 9]), page([1, 1, 9, 9]), W, H)).toEqual([]);
  // Only the page number changes: it is better than nothing.
  expect(changedAreas(page(), page([90, 95, 3, 2]), W, H)).toHaveLength(1);
});
it("chaque effet part et arrive avec les mêmes réglages, et finit entièrement visible", () => {
  for (const [k] of EFFECTS) for (const step of [true, false]) {
    expect(Object.keys(startOf(k, step))).toEqual(Object.keys(endOf(k, step)));
    expect(endOf(k, step).opacity ?? 1).toBe(1);
  }
});
