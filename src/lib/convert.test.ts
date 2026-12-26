import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DE } from "../i18n/de";
import { EN } from "../i18n/en";
import { IMPORT_EXTENSIONS, isImportable, nameFrom, NOTES, noteLines } from "./convert";

const dir = "crates/typhive-core/src/convert";
const rust = readdirSync(dir).filter((f) => f.endsWith(".rs")).map((f) => readFileSync(`${dir}/${f}`, "utf8")).join("\n");

describe("bilan des conversions", () => {
  it("chaque remarque du moteur a sa phrase, traduite", () => {
    const keys = new Set<string>();
    for (const m of rust.matchAll(/note\(&?(?:format!\()?"([a-z_]+)[:"]/g)) keys.add(m[1]!);
    for (const m of rust.matchAll(/entry\("([a-z_]+)"(?:\.into\(\))?\)/g)) keys.add(m[1]!);
    for (const m of rust.matchAll(/\(format!\("([a-z]+):\{/g)) keys.add(m[1]!);
    for (const m of rust.matchAll(/\("([a-z_]+)"\.(?:into|to_string)\(\), (?:1|broken)\)/g)) keys.add(m[1]!);
    keys.delete("tables"); // counted, never shown (pdf_in.rs)
    expect(keys.size).toBeGreaterThan(30);
    expect([...keys].filter((k) => !NOTES[k])).toEqual([]);
    for (const [k, p] of Object.entries(NOTES)) {
      expect(keys.has(k), `« ${k} » n'est plus écrit par le moteur`).toBe(true);
      expect(EN[p], p).toBeTruthy();
      expect(DE[p], p).toBeTruthy();
    }
  });
  it("réunit les remarques du même genre", () => {
    expect(noteLines([["font:Aptos", 1], ["font:Cambria", 2], ["chart", 3], ["scan", 1]])).toEqual([
      "Police absente de cet ordinateur, remplacée : Aptos, Cambria",
      "Graphique d'Office : à refaire, ou à coller en image. (3 ×)",
      "Page numérisée (une photo) : reprise en image, son texte ne peut pas être modifié.",
    ]);
    expect(noteLines([["inconnu:x", 1]])).toEqual(["inconnu : x"]);
    expect(noteLines([])).toEqual([]);
  });
  it("mêmes formats que le moteur, et nom tiré du fichier", () => {
    expect(rust).toContain(`FORMATS: &[&str] = &[${["docx", "docm", "xlsx", "xlsm", "pptx", "pptm", "pdf", "tex"].map((e) => `"${e}"`).join(", ")}]`);
    expect([...IMPORT_EXTENSIONS].sort()).toEqual(["docm", "docx", "pdf", "pptm", "pptx", "tex", "xlsm", "xlsx"]);
    expect(isImportable("C:\\a\\Mon rapport.DOCX")).toBe(true);
    expect(isImportable("a.doc")).toBe(false);
    expect(nameFrom("C:\\a\\Mon rapport v1.2.docx")).toBe("Mon rapport v1.2");
    expect(nameFrom("/x/.tex")).toBe("document");
  });
});
