import { describe, expect, it } from "vitest";
import { EXPORT_PREF, exportLabel, lastExport, rememberExport } from "./export-memory";

describe("réglages d'export enregistrés", () => {
  const A = "C:\\Cours\\Rapport";
  it("se souvient du dernier export de chaque projet, quelle que soit l'écriture du chemin", () => {
    const one = rememberExport({}, A, { format: "pdf", dest: "C:/Cours/Rapport/rapport.pdf", ppi: 150 });
    const prefs = { [EXPORT_PREF]: rememberExport({ [EXPORT_PREF]: one }, "D:/autre", { format: "png", dest: "D:/autre/p.png", ppi: 300 }) };
    expect(lastExport(prefs, "c:/cours/rapport")).toEqual({ format: "pdf", dest: "C:/Cours/Rapport/rapport.pdf", ppi: 150 });
    expect(lastExport(prefs, "D:/autre")?.ppi).toBe(300);
    expect(lastExport(prefs, "E:/jamais")).toBeNull();
  });
  it("le nouvel export remplace l'ancien ; la liste reste courte ; un réglage abîmé est ignoré", () => {
    let all: Record<string, unknown> = {};
    for (let i = 0; i < 80; i++) all = rememberExport({ [EXPORT_PREF]: all }, `C:/p${i}`, { format: "pdf", dest: `C:/p${i}/a.pdf`, ppi: 150 });
    expect(Object.keys(all)).toHaveLength(60);
    all = rememberExport({ [EXPORT_PREF]: all }, "C:/p79", { format: "svg", dest: "C:/p79/a.svg", ppi: 150 });
    expect(lastExport({ [EXPORT_PREF]: all }, "C:/p79")?.format).toBe("svg");
    expect(lastExport({ [EXPORT_PREF]: { [A]: { format: "doc", dest: "x", ppi: 1 } } }, A)).toBeNull();
    expect(lastExport({ [EXPORT_PREF]: "abîmé" }, A)).toBeNull();
  });
  it("ce que dira le bouton", () => {
    expect(exportLabel({ format: "pdfa", dest: "C:\\Rendus\\memoire.pdf", ppi: 150 })).toBe("PDF/A → memoire.pdf");
  });
});
