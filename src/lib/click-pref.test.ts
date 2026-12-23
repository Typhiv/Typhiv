import { expect, it } from "vitest";
import { directClick } from "./click-pref";

it("coché (par défaut) : clic = le texte écrit, Alt + clic = la fonction ; décoché : l'inverse", () => {
  expect([directClick(false, {}), directClick(true, {})]).toEqual([false, true]);
  expect([directClick(false, { clickToText: true }), directClick(true, { clickToText: true })]).toEqual([false, true]);
  expect([directClick(false, { clickToText: false }), directClick(true, { clickToText: false })]).toEqual([true, false]);
});
