import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Snippet } from "../api";
import { startersIn, STARTERS } from "./starter-snippets";

const rust = readFileSync("crates/typhive-core/src/store.rs", "utf8");
const list: Snippet[] = [...rust.matchAll(/s\("(\w+)", "([^"]+)", "([^"]+)", "(\w+)", "([^"]*)",\s*("(?:[^"\\]|\\.)*")\)/g)]
  .map((m) => ({ id: m[1]!, name: m[2]!, category: m[3]!, prefix: m[4]!, shortcut: m[5]!, body: JSON.parse(m[6]!) as string }) as Snippet);

describe("snippets de départ", () => {
  it("ceux du moteur (store.rs) sont tous connus, avec exactement le même texte français", () => {
    expect(list.map((s) => s.id).sort()).toEqual(Object.keys(STARTERS).sort());
    expect(startersIn(list, "fr")).toEqual(list);
    for (const s of list) {
      expect(STARTERS[s.id]!.name.fr).toBe(s.name);
      expect(STARTERS[s.id]!.category.fr).toBe(s.category);
      if (STARTERS[s.id]!.body) expect(STARTERS[s.id]!.body!.fr).toBe(s.body);
    }
  });
  it("anglais, allemand, et retour au français même après avoir été enregistrés dans une autre langue", () => {
    const de = startersIn(list, "de");
    expect(de.find((s) => s.id === "fig")).toMatchObject({ name: "Abbildung mit Beschriftung", category: "Layout" });
    expect(de.find((s) => s.id === "fig")!.body).toContain("caption: [Beschriftung]");
    expect(startersIn(startersIn(de, "en"), "fr")).toEqual(list);
  });
  it("ce que l'utilisateur a changé, et ses propres snippets, ne bougent pas", () => {
    const mine = [{ ...list.find((s) => s.id === "eq")!, name: "Ma somme", body: "$ x $" }, { ...list[0]!, id: "autre" }];
    expect(startersIn(mine, "en")).toEqual([{ ...mine[0], category: "Math" }, mine[1]]);
  });
});
