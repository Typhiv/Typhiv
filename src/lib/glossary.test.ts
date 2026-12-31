import { describe, expect, it } from "vitest";
import { emptyWord, keyFor, matches } from "./glossary";

describe("glossary", () => {
  it("suggests a word that can be written after @", () => {
    const free = () => false;
    expect(["HEI", "HES-SO", "p. ex.", "Écluse", "Größe", "…", "3D"].map((s) => keyFor(s, free))).toEqual(["hei", "hes-so", "p-ex", "ecluse", "grosse", "", "3d"]);
    expect(keyFor("HEI", (k) => ["hei", "hei-2"].includes(k))).toBe("hei-3");
  });
  it("finds a word without its accents, in all its fields", () => {
    const w = { ...emptyWord(), key: "hei", short: "HEI", long: "Haute École d'Ingénierie" };
    expect([matches(w, "ecole"), matches(w, " hei "), matches(w, ""), matches(w, "pwm")]).toEqual([true, true, true, false]);
  });
});
