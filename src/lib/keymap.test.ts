import { describe, expect, it } from "vitest";
import { pretty, ACTIONS, checkCombo, comboOf, defaultCombo, findAction, shortcutOf } from "./keymap";

describe("keymap", () => {
  it("les raccourcis par défaut sont uniques", () => {
    const all = ACTIONS.map(defaultCombo);
    expect(new Set(all).size).toBe(all.length);
  });
  it("la personnalisation l'emporte et libère l'ancienne combinaison", () => {
    const save = ACTIONS.find((a) => a.id === "save")!;
    const o = { save: "Ctrl+Alt+S" };
    expect(comboOf(save, o)).toBe("Ctrl+Alt+S");
    expect(findAction("Ctrl+S", o)).toBeUndefined();
    expect(findAction("Ctrl+Alt+S", o)?.id).toBe("save");
  });
  it("détecte les conflits entre actions", () => {
    expect(checkCombo("Ctrl+K", {}, "save")).toMatch(/Palette/);
    expect(checkCombo("Ctrl+K", {}, "palette")).toBeNull();
  });
  it("la virgule des réglages", () => expect(findAction("Ctrl+Comma", {})?.id).toBe("settings"));
});

describe("nom des touches dans la langue de l'interface", () => {
  it("français, anglais, allemand", () => {
    expect(["fr", "en", "de"].map((l) => pretty("Ctrl+Shift+O", l as "fr"))).toEqual(["Ctrl+Maj+O", "Ctrl+Shift+O", "Strg+Umschalt+O"]);
    expect(pretty("Ctrl+Alt+Enter", "de")).toBe("Strg+Alt+Eingabe");
    expect(pretty("Ctrl+Comma", "de")).toBe("Strg+,");
    expect(pretty("Cmd+Shift+K", "en")).toBe("Cmd+Shift+K");
    expect(pretty("F5", "de")).toBe("F5");
  });
  it("le raccourci choisi par l'utilisateur est montré partout, pas celui d'origine", () => {
    expect(shortcutOf("clone", {})).toMatch(/^(Ctrl|Cmd)\+Maj\+O$/);
    expect(shortcutOf("clone", { shortcuts: { clone: "Ctrl+Alt+G" } })).toBe("Ctrl+Alt+G");
  });
});
