// Fichier modifié en dehors de Typhiv pendant qu'il est ouvert (vu chez l'utilisateur le 23.12.2026 : Git voyait la
// modification, l'onglet montrait l'ancien texte, et l'enregistrement automatique l'aurait remise dans le dossier).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { closeTab, leaveProjectDetailed, openFile, refreshGit, refreshTree, reloadAll, saveBeforeClosing, saveFile, setBuffer, touched, watchTrees } from "../actions";
import { emptyProject, getProject, updateProject, useStore } from "../store";
import { sameText, smallestChange } from "./eol";
import { answerModal, installFakeApi, sleep, type FakeDisk } from "./fake-api";

const ROOT = "C:/Projets/carnet";
const init = useStore.getState();
let disk: FakeDisk;
const p = () => getProject(ROOT)!;
const onDisk = (f = "a.typ") => disk.files.get(f);
/** Lecture de la liste, comme toutes les 3 secondes, puis de quoi laisser finir ce qu'elle a lancé. */
const look = async () => { await refreshTree(ROOT, true); await sleep(20); };

beforeEach(async () => {
  disk = installFakeApi({ "main.typ": "m", "a.typ": "un\ndeux\n", "b.typ": "b" });
  useStore.setState({ panes: [ROOT], modal: null, toasts: [], online: true, readOnly: {}, settings: { ...init.settings, autosave: false }, projects: { [ROOT]: { ...emptyProject(ROOT), main: "main.typ", tabs: ["a.typ"], active: "a.typ", buffers: { "a.typ": "un\ndeux\n" }, saved: { "a.typ": "un\ndeux\n" } } } });
  updateProject(ROOT, { tree: await api.listTree(ROOT) });
});
afterEach(async () => { useStore.setState({ modal: null }); await sleep(80); vi.restoreAllMocks(); useStore.setState({ panes: init.panes, projects: init.projects, toasts: [], settings: init.settings }); });

describe("fichier modifié en dehors de Typhiv", () => {
  it("le texte de l'onglet suit tout seul, même à taille égale, et l'aperçu est refait", async () => {
    const compile = vi.spyOn(api, "compile");
    const stop = watchTrees(10);
    try {
      disk.files.set("a.typ", "un\nDEUX\n");
      await vi.waitFor(() => expect(p().buffers["a.typ"]).toBe("un\nDEUX\n"));
    } finally { stop(); }
    expect([p().saved["a.typ"], p().rev["a.typ"]]).toEqual(["un\nDEUX\n", 1]);
    await vi.waitFor(() => expect(compile).toHaveBeenCalled());
    expect(useStore.getState().modal).toBeNull();
  });
  it("un fichier pas ouvert : l'aperçu est refait, aucun onglet ne s'ouvre", async () => {
    const compile = vi.spyOn(api, "compile");
    disk.files.set("b.typ", "autre");
    await look();
    await vi.waitFor(() => expect(compile).toHaveBeenCalled());
    expect(p().tabs).toEqual(["a.typ"]);
  });
  it("nos propres enregistrements et les fins de ligne de Windows ne comptent pas comme une modification", async () => {
    setBuffer(ROOT, "a.typ", "un\ntrois\n");
    expect(await saveFile(ROOT, "a.typ")).toBe(true);
    disk.files.set("a.typ", "un\r\ntrois\r\n"); // ce que le moteur écrit dans un fichier Windows
    await look();
    await reloadAll(ROOT);
    expect([p().buffers["a.typ"], p().rev["a.typ"] ?? 0]).toEqual(["un\ntrois\n", 0]);
    setBuffer(ROOT, "a.typ", "un\nquatre\n");
    expect(await saveFile(ROOT, "a.typ")).toBe(true);
    expect(useStore.getState().modal).toBeNull();
  });
  it("enregistrer juste après une modification extérieure n'écrase rien : on demande, et « Celle du dossier » se défait", async () => {
    disk.files.set("a.typ", "IA\n");
    setBuffer(ROOT, "a.typ", "moi\n");
    expect(await saveFile(ROOT, "a.typ")).toBe(false);
    expect(onDisk()).toBe("IA\n");
    await answerModal("disk");
    await vi.waitFor(() => expect(p().buffers["a.typ"]).toBe("IA\n"));
    useStore.getState().toasts.at(-1)!.action!.run();
    expect(p().buffers["a.typ"]).toBe("moi\n");
    expect(await saveFile(ROOT, "a.typ")).toBe(true);
    expect(onDisk()).toBe("moi\n");
  });
  it("« La mienne » écrit la mienne ; « Les deux » la garde à part, sous un nom libre", async () => {
    disk.files.set("a.typ", "IA\n");
    setBuffer(ROOT, "a.typ", "moi\n");
    await look();
    await answerModal("mine");
    await vi.waitFor(() => expect(onDisk()).toBe("moi\n"));
    disk.files.set("a.typ", "IA 2\n");
    disk.files.set("a-ma-version.typ", "déjà là");
    setBuffer(ROOT, "a.typ", "moi 2\n");
    await look();
    await answerModal("both");
    await vi.waitFor(() => expect(onDisk("a-ma-version-2.typ")).toBe("moi 2\n"));
    await vi.waitFor(() => expect(p().buffers["a.typ"]).toBe("IA 2\n"));
    expect([onDisk(), onDisk("a-ma-version.typ")]).toEqual(["IA 2\n", "déjà là"]);
  });
  it("question fermée sans répondre : rien n'est écrit ni perdu, et elle revient au prochain enregistrement", async () => {
    disk.files.set("a.typ", "IA\n");
    setBuffer(ROOT, "a.typ", "moi\n");
    await saveFile(ROOT, "a.typ");
    await answerModal(null);
    await sleep(80);
    expect([onDisk(), p().buffers["a.typ"]]).toEqual(["IA\n", "moi\n"]);
    expect(await saveFile(ROOT, "a.typ")).toBe(false);
    expect((await answerModal("disk")).title).toBe("Fichier modifié des deux côtés");
    await sleep(30);
  });
  it("fichier protégé : message clair avec son nom, et le texte reste à l'écran", async () => {
    vi.spyOn(api, "writeText").mockRejectedValue("Erreur de fichier : Accès refusé. (os error 5)");
    setBuffer(ROOT, "a.typ", "moi\n");
    expect(await saveFile(ROOT, "a.typ")).toBe(false);
    const said = useStore.getState().toasts.at(-1)!;
    expect(said.text).toMatch(/^« a\.typ » est protégé/);
    expect(said.text).not.toContain("os error");
    expect(said.details).toContain("os error 5");
    expect(p().buffers["a.typ"]).toBe("moi\n");
  });
  it("projet qu'on ferme : les deux versions sont gardées, sans question", async () => {
    disk.files.set("a.typ", "IA\n");
    setBuffer(ROOT, "a.typ", "moi\n");
    expect(await saveBeforeClosing(ROOT)).toBe(true);
    expect([onDisk(), onDisk("a-ma-version.typ")]).toEqual(["IA\n", "moi\n"]);
  });
  it("fermer l'onglet ou le projet attend la réponse, sans deuxième question", async () => {
    disk.files.set("a.typ", "IA\n");
    setBuffer(ROOT, "a.typ", "moi\n");
    const tab = closeTab(ROOT, "a.typ");
    expect((await answerModal("mine")).title).toBe("Fichier modifié des deux côtés");
    await tab;
    expect([onDisk(), p().tabs, useStore.getState().modal]).toEqual(["moi\n", [], null]);
    updateProject(ROOT, { tabs: ["b.typ"], active: "b.typ", buffers: { "b.typ": "moi" }, saved: { "b.typ": "b" } });
    disk.files.set("b.typ", "IA");
    const leave = leaveProjectDetailed(ROOT, false);
    expect((await answerModal("mine")).title).toBe("Fichier modifié des deux côtés");
    expect(await leave).not.toBe("stay");
    expect(onDisk("b.typ")).toBe("moi");
  });
  it("Git annonce une modification : l'onglet montre cette version, même si la date du fichier n'a rien dit ; Git n'est pas relancé en boucle", async () => {
    disk.files.set("a.typ", "IA\n");
    const status = vi.spyOn(api, "gitStatus").mockResolvedValue({ is_repo: false, branch: "", upstream: null, ahead: 0, behind: 0, has_remote: false, in_merge: false, identity_missing: false, files: [{ path: "a.typ", index: " ", worktree: "M", conflicted: false }, { path: "b.typ", index: " ", worktree: "M", conflicted: false }] });
    await refreshGit(ROOT);
    await vi.waitFor(() => expect(p().buffers["a.typ"]).toBe("IA\n"));
    expect(p().buffers["b.typ"]).toBeUndefined();
    await sleep(1500);
    expect(status).toHaveBeenCalledTimes(2); // une relecture après le changement, puis plus rien
    // Rouvrir un onglet déjà ouvert vérifie aussi.
    disk.files.set("a.typ", "IA 2\n");
    await openFile(ROOT, "a.typ");
    expect(p().buffers["a.typ"]).toBe("IA 2\n");
  });
  it("fichier occupé un instant par l'autre programme : relu un peu après", async () => {
    disk.files.set("a.typ", "IA\n");
    vi.spyOn(api, "readText").mockRejectedValueOnce(new Error("occupé"));
    await refreshTree(ROOT, true);
    await vi.waitFor(() => expect(p().buffers["a.typ"]).toBe("IA\n"));
  });
  it("une relecture pendant qu'on enregistre ne ramène jamais l'ancien texte", async () => {
    for (let n = 0; n < 40; n++) {
      setBuffer(ROOT, "a.typ", `frappe ${n}\n`);
      const save = saveFile(ROOT, "a.typ");
      void refreshTree(ROOT, true);
      if (n % 3 === 0) await save;
      setBuffer(ROOT, "a.typ", `frappe ${n} bis\n`);
      void saveFile(ROOT, "a.typ");
    }
    await sleep(80);
    await saveFile(ROOT, "a.typ");
    expect([p().buffers["a.typ"], onDisk()]).toEqual(["frappe 39 bis\n", "frappe 39 bis\n"]);
    expect(useStore.getState().modal).toBeNull();
  });
  it("date changée, fichier ajouté ou retiré ; plus petit morceau remplacé dans l'éditeur", () => {
    const e = (path: string, modified: number, is_dir = false) => ({ path, is_dir, kind: "typst" as const, size: 1, modified });
    expect(touched([e("a", 1), e("b", 1), e("d", 1, true)], [e("a", 2), e("c", 1), e("d", 2, true)])).toEqual(["a"]);
    expect(sameText("a\r\nb", "a\nb")).toBe(true);
    for (const [a, b] of [["abcdef", "abXdef"], ["aaa", "aa"], ["", "x"], ["x", ""], ["abab", "ab"], ["é\nb", "é\nc\nb"]] as const) {
      const c = smallestChange(a, b);
      expect(a.slice(0, c.from) + c.insert + a.slice(c.to)).toBe(b);
    }
  });
});
