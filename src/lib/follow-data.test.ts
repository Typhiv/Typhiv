// Charts follow their Excel / CSV file; Office documents are never read as text.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chartSource, dataSources, followData, markSource, openFile, openProjectAt, setBuffer, updateChartData } from "../actions";
import { api } from "../api";
import { getProject, useStore } from "../store";
import { answerModal, installFakeApi, sleep, until, type FakeDisk } from "./fake-api";
import { table } from "./fake-table";
import { officeApp } from "./office-files";

const ROOT = "C:/projets/suivi", DATA = "donnees/ventes.csv", FILE = "D:/Bureau/ventes.csv";
let disk: FakeDisk, stamp: string | null, now: ReturnType<typeof table>;
const toasts = () => useStore.getState().toasts.map((x) => x.text).join("\n");
const read = (csv: string) => { const [h, ...r] = csv.trim().split("\n").map((l) => l.split(",")); return table(h!, ...r.map((x) => x.map((c) => (/^[\d.]+$/.test(c) ? Number(c) : c)))); };

beforeEach(async () => {
  disk = installFakeApi({ "main.typ": "= Ventes", [DATA]: "Ville,2025\nParis,12\n", "lettre.docx": "PK\u0003" });
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], readOnly: {} });
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => !!getProject(ROOT)?.tree.length, "projet");
  stamp = "1"; now = table(["Ville", "2025"], ["Paris", 12]);
  vi.spyOn(api, "tableStamps").mockImplementation(async (f) => f.map(() => stamp));
  vi.spyOn(api, "tableRead").mockImplementation(async () => now);
  vi.spyOn(api, "tablePaste").mockImplementation(async (s) => read(s));
  await updateChartData(ROOT, DATA, disk.files.get(DATA)!, { file: FILE, sheet: null });
  await followData(ROOT);
  disk.writes.length = 0;
});
afterEach(async () => { await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], readOnly: {} }); });
const save = (v: number) => { stamp = String(Number(stamp) + 1); now = table(["Ville", "2025"], ["Paris", v]); };

describe("les graphiques suivent leur fichier", () => {
  it("fichier enregistré de nouveau : la copie change, une seule fois ; rien de changé : rien n'est lu ni écrit", async () => {
    const reads = vi.mocked(api.tableRead).mock.calls.length;
    await followData(ROOT);
    expect(vi.mocked(api.tableRead).mock.calls.length).toBe(reads);
    save(15);
    await followData(ROOT); await followData(ROOT);
    expect(disk.writes.length).toBe(1);
    expect(disk.files.get(DATA)).toContain("15");
    expect(toasts()).toContain("ventes.csv");
    save(16);
    await followData(ROOT);
    expect(disk.files.get(DATA)).toContain("16");
  });

  it("la copie a été corrigée dans le projet : on demande, et rien n'est perdu sans accord", async () => {
    disk.files.set(DATA, "Ville,2025\nParis,99\n");
    save(15);
    const a = followData(ROOT);
    await until(() => useStore.getState().modal?.type === "choice", "question");
    answerModal("mine"); await a;
    expect(disk.files.get(DATA)).toContain("99");
    await followData(ROOT); // not asked again for the same save
    expect(useStore.getState().modal).toBeNull();
    save(20);
    const b = followData(ROOT);
    await until(() => useStore.getState().modal?.type === "choice", "question");
    answerModal("file"); await b;
    expect(disk.files.get(DATA)).toContain("20");
  });

  it("colonne disparue, fichier déplacé, fichier occupé, suivi arrêté, lecture seule, frappe en cours", async () => {
    stamp = "a"; now = table(["Ville", "2026"], ["Paris", 1]);
    await followData(ROOT); await followData(ROOT);
    expect(disk.writes).toEqual([]);
    expect(useStore.getState().toasts.filter((x) => x.kind === "error").length).toBe(1);
    stamp = null; await followData(ROOT);
    stamp = "5"; save(30);
    vi.mocked(api.tableRead).mockRejectedValueOnce(new Error("occupé"));
    await followData(ROOT);
    expect(disk.writes).toEqual([]);
    await followData(ROOT); // Excel has finished
    expect(disk.files.get(DATA)).toContain("30");
    markSource(ROOT, DATA, { follow: false });
    save(31); await followData(ROOT);
    expect(disk.files.get(DATA)).toContain("30");
    markSource(ROOT, DATA, { follow: true });
    useStore.setState({ readOnly: { [ROOT]: true } as never }); await followData(ROOT);
    expect(disk.files.get(DATA)).toContain("30");
    useStore.setState({ readOnly: {} });
    await openFile(ROOT, DATA);
    setBuffer(ROOT, DATA, "Ville,2025\nParis,77\n");
    await followData(ROOT);
    expect(getProject(ROOT)!.buffers[DATA]).toContain("77");
  });

  it("feuille Excel supprimée : une autre ne prend pas sa place", async () => {
    markSource(ROOT, DATA, { sheet: "Ventes" });
    save(50); now = { ...now, sheet: "Autre" };
    await followData(ROOT);
    expect(disk.writes).toEqual([]);
    expect(toasts()).toContain("Ventes");
    expect(chartSource(ROOT, DATA)?.file).toBe(FILE);
    expect(dataSources(ROOT).length).toBe(1);
  });
});

it("document Word : ouvert dans un onglet, jamais lu comme du texte", async () => {
  await openFile(ROOT, "lettre.docx");
  expect(getProject(ROOT)!.active).toBe("lettre.docx");
  expect(getProject(ROOT)!.buffers["lettre.docx"]).toBeUndefined();
  expect([officeApp("a/b.XLSX"), officeApp("x.pptx"), officeApp("x.csv"), officeApp("x.typ")]).toEqual(["Excel", "PowerPoint", null, null]);
});
