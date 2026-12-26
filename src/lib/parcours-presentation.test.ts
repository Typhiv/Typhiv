// Presentation in the "Format" panel, file dragged onto the home page, export with the user's Word template.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dropFiles, exportOffice, openProjectAt, outOfSettings } from "../actions";
import { api } from "../api";
import { FormatPanel } from "../panels/FormatPanel";
import { getProject, useStore, type Project } from "../store";
import { wordModel } from "./convert";
import * as dialog from "./dialog";
import { installFakeApi, sleep, until } from "./fake-api";

const ROOT = "C:/projets/expose";
const toasts = () => useStore.getState().toasts.map((x) => x.text);

beforeEach(() => {
  installFakeApi({ "main.typ": "= A" });
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], home: true });
});
afterEach(async () => { await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], home: false }); });

// Requested on 26 Dec 2026: nothing above the code, everything in the "Format" panel.
it("le panneau Format contient tout ce qu'il faut pour une présentation, et rien ne reste au-dessus du code", () => {
  const html = renderToStaticMarkup(createElement(FormatPanel, { project: { root: ROOT } as Project }));
  for (const w of ["Diapositive", "Note du présentateur", "Apparition pas à pas", "Schéma", "Vidéo", "Formule visuelle", "Tableau"]) expect(html.split(`>${w}<`), w).toHaveLength(2);
  // Asked again the same day: « Présenter » only at the top, next to the views.
  expect(html).not.toContain("▶ Présenter");
  const top = readFileSync("src/components/Pane.tsx", "utf8");
  expect(top).toContain("▶ Présenter</Btn>");
  expect(top).not.toContain("PresentationBar");
});

it("fichier à peine ouvert : une diapositive ne va jamais avant les réglages", () => {
  for (const f of ["demo", "en/demo", "de/demo", "slides"]) {
    const doc = readFileSync(`crates/typhive-core/templates/${f}/main.typ`, "utf8").replace(/\r\n/g, "\n");
    const at = (s: string) => doc.indexOf(s);
    for (const p of [0, at("#set page(") + 12, at("#show heading") + 5]) expect(outOfSettings(doc, p), `${f} ${p}`).toBe(doc.length);
    // Cursor in a slide, or at the end: we write where it is.
    for (const p of [doc.search(/^= /m) + 3, doc.length]) expect(outOfSettings(doc, p), `${f} ${p}`).toBeNull();
  }
  expect(outOfSettings("", 0)).toBeNull();
  expect(outOfSettings("#set page(width: 1cm)\n", 22)).toBeNull();
  expect(outOfSettings("#show heading: it => {\n  it\n}\n= A", 25)).toBe(33);
});

// Seen on 26 Dec 2026: the export window crashed as soon as Word was chosen.
it("aucun composant ne fabrique un objet neuf dans un sélecteur", () => {
  for (const d of ["src/components", "src/panels"]) for (const f of readdirSync(d)) if (f.endsWith(".tsx")) expect(readFileSync(`${d}/${f}`, "utf8"), f).not.toMatch(/useStore\(\(s\) => (?:wordModel\(|\(\{|\[|[^\n]*(?:\?\?|:) (?:\[\]|\{\})\))/);
});

it("accueil : un document glissé ouvre la conversion, le premier seulement", async () => {
  await dropFiles(["C:/x/photo.png", "C:/x/Cours.DOCX", "C:/x/autre.pdf"]);
  expect(useStore.getState().modal).toEqual({ type: "import-doc", file: "C:/x/Cours.DOCX" });
  expect(toasts().join()).toContain("Un document à la fois");
  // Open window: it is never replaced.
  await dropFiles(["C:/x/autre.pdf"]);
  expect(useStore.getState().modal).toEqual({ type: "import-doc", file: "C:/x/Cours.DOCX" });
});

it("accueil : ancien format, image et rien du tout", async () => {
  vi.mocked(api.openedPath).mockResolvedValue(null as never);
  await dropFiles([]);
  expect(toasts()).toEqual([]);
  await dropFiles(["C:/x/vieux.doc"]);
  expect(toasts().at(-1)).toContain("Ancien format d'Office");
  expect(api.openedPath).not.toHaveBeenCalled();
  await dropFiles(["C:/x/photo.png"]);
  expect(api.openedPath).toHaveBeenCalledWith("C:/x/photo.png");
  expect(toasts().at(-1)).toContain("Ici, glissez un document");
  expect(useStore.getState().modal).toBeNull();
});

it("accueil : un dossier ou un .typ glissé s'ouvre", async () => {
  vi.mocked(api.openedPath).mockResolvedValue({ root: ROOT, file: "main.typ", loose: null } as never);
  await dropFiles([`${ROOT}/main.typ`]);
  await until(() => !!getProject(ROOT)?.tabs.length, "projet ouvert");
  expect(toasts().join()).not.toContain("Ici, glissez");
});

it("projet ouvert : un Word glissé va dans le projet, sans conversion", async () => {
  await openProjectAt(ROOT, 0, { remember: false });
  useStore.setState({ home: false });
  await dropFiles(["C:/x/Cours.docx"]);
  expect(useStore.getState().modal).not.toMatchObject({ type: "import-doc" });
});

it("modèle Word : gardé dans les réglages, envoyé seulement pour Word", async () => {
  expect(wordModel({})).toEqual({ file: "", on: false });
  expect(wordModel({ wordModel: { on: true } })).toEqual({ file: "", on: false });
  expect(wordModel({ wordModel: { file: 3, on: true } })).toEqual({ file: "", on: false });
  expect(wordModel({ wordModel: { file: "C:/e.dotx", on: false } })).toEqual({ file: "C:/e.dotx", on: false });
  expect(wordModel({ wordModel: { file: "C:/e.dotx", on: true } })).toEqual({ file: "C:/e.dotx", on: true });

  await openProjectAt(ROOT, 0, { remember: false });
  vi.spyOn(dialog, "save").mockResolvedValue("C:/sortie/x");
  vi.mocked(api.convertExport).mockResolvedValue({ file: "C:/sortie/x", notes: [] } as never);
  const last = () => vi.mocked(api.convertExport).mock.calls.at(-1)!;
  await exportOffice(ROOT, { kind: "docx", slides: "exact", notes: true, model: "C:/e.dotx" });
  expect(last().at(-1)).toBe("C:/e.dotx");
  await exportOffice(ROOT, { kind: "docx", slides: "exact", notes: true });
  expect(last().at(-1)).toBeNull();
  await exportOffice(ROOT, { kind: "pptx", slides: "exact", notes: true, model: "C:/e.dotx" });
  expect(last().at(-1)).toBeNull();
});
