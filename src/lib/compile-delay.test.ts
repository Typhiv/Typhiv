import { describe, expect, it } from "vitest";
import { compileDelay } from "./compile-delay";

describe("attente avant de compiler", () => {
  it("presque rien pour un document rapide, la durée d'une compilation pour un long, avec un plafond", () => {
    expect(compileDelay(undefined)).toBe(50);
    expect(compileDelay(5)).toBe(50);
    expect(compileDelay(180.4)).toBe(180);
    expect(compileDelay(5000)).toBe(400);
  });
});
