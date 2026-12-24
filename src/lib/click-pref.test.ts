import { expect, it } from "vitest";
import { directClick, wheelTurns } from "./click-pref";

it("coché (par défaut) : clic = le texte écrit, Alt + clic = la fonction ; décoché : l'inverse", () => {
  expect([directClick(false, {}), directClick(true, {})]).toEqual([false, true]);
  expect([directClick(false, { clickToText: true }), directClick(true, { clickToText: true })]).toEqual([false, true]);
  expect([directClick(false, { clickToText: false }), directClick(true, { clickToText: false })]).toEqual([true, false]);
});

it("présentation : la molette change de page, sauf si le réglage est décoché", () => {
  expect([{}, { wheelPages: true }, { wheelPages: false }].map(wheelTurns)).toEqual([true, true, false]);
});
