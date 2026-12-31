import { expect, it } from "vitest";
import { mayClose } from "./Dialog";

it("un travail en cours garde la fenêtre ouverte ; un texte commencé la protège d'un clic à côté", () => {
  for (const how of ["beside", "esc"] as const) {
    expect(mayClose(how, {})).toBe(true);
    expect(mayClose(how, { busy: true })).toBe(false);
    expect(mayClose(how, { busy: true, filled: true })).toBe(false);
  }
  expect(mayClose("beside", { filled: true })).toBe(false);
  expect(mayClose("esc", { filled: true })).toBe(true);
});
