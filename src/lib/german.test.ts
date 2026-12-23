// Correcteur allemand avec le vrai dictionnaire : pas de mot juste souligné, les vraies fautes toujours trouvées.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { accepts, makeSpeller } from "./speller";

const load = (l: string) => makeSpeller(l, readFileSync(`node_modules/dictionary-${l}/index.aff`, "utf8"), readFileSync(`node_modules/dictionary-${l}/index.dic`, "utf8"));
const de = load("de");
const refused = (s: string) => s.split(" ").filter((w) => !accepts(de, w));

it("les verbes et mots courants ne sont plus soulignés", () => {
  expect(refused("gehen schreiben öffnen formen ankündigen Gehen Schreiben lesen Lesen essen arbeiten Haus Häuser schön schöner geht ging Straße")).toEqual([]);
});

it("mots composés, même à trois morceaux, au pluriel ou avec trait d'union", () => {
  expect(refused("Rechtschreibprüfung Arbeitszeit Haustür Haustüren Schriftgröße Seitenumbruch Fehlermeldungen Tastenkombinationen Arbeitszeitregelung Export-Einstellungen")).toEqual([]);
  expect(refused("Rechtschreib Arbeits"), "« Rechtschreib- und Grammatikprüfung »").toEqual([]);
});

it("les fautes restent trouvées, dans un mot simple ou composé, et les noms sans majuscule aussi", () => {
  const bad = "gehenn schreibn öfnen Rechtschreibprüfnug Arbeitszeti Haustürr Schriftgrösze arbeitszeit haus prüfung";
  expect(refused(bad)).toEqual(bad.split(" "));
});

it("suggestions et mots ajoutés par l'utilisateur", () => {
  expect(de.suggest("schreibn")).toContain("schreiben");
  expect(accepts(de, "Typhivius")).toBe(false);
  de.add("Typhivius");
  expect(accepts(de, "Typhivius")).toBe(true);
});

it("un mot très long et faux est refusé sans attente", () => {
  const t = Date.now();
  expect(accepts(de, "Arbeits" + "arbeits".repeat(40) + "xq")).toBe(false);
  expect(Date.now() - t).toBeLessThan(1000);
});

it("les autres langues gardent le correcteur habituel", () => {
  const en = load("en");
  expect(accepts(en, "writing")).toBe(true);
  expect(accepts(en, "well-known")).toBe(true);
  expect(accepts(en, "writting")).toBe(false);
}, 30000);
