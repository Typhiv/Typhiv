// Fichier ajouté à la main dans le dossier du projet (image collée avec l'explorateur…) : il doit apparaître dans Typhiv.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, type FakeDisk } from "./fake-api";
import { api } from "../api";
import { newFile, refreshTree, refreshTreesOnFocus, reloadFiles, watchTrees } from "../actions";
import { emptyProject, useStore } from "../store";

const ROOT = "C:/Projets/labo";
const init = useStore.getState();
let disk: FakeDisk;
const paths = () => (useStore.getState().projects[ROOT]?.tree ?? []).map((e) => e.path);
const wait = () => new Promise((r) => setTimeout(r, 20));

describe("relire les fichiers du projet", () => {
  beforeEach(() => {
    disk = installFakeApi({ "main.typ": "= Labo\n" });
    useStore.setState({ projects: { [ROOT]: { ...emptyProject(ROOT), tree: [{ path: "main.typ", is_dir: false, kind: "typst", size: 7 }] } }, toasts: [] });
  });
  afterEach(() => useStore.setState({ projects: init.projects, toasts: init.toasts }));

  it("le bouton ↻ fait apparaître une image ajoutée à la main, et le dit", async () => {
    disk.files.set("assets/logo.png", "PNG");
    await reloadFiles(ROOT);
    expect(paths()).toEqual(["assets", "assets/logo.png", "main.typ"]);
    expect(useStore.getState().toasts.at(-1)?.text).toBe("Liste des fichiers mise à jour.");
    await reloadFiles(ROOT);
    expect(useStore.getState().toasts.at(-1)?.text).toBe("La liste des fichiers était déjà à jour.");
  });

  it("revenir dans Typhiv relit tout seul les projets ouverts (pas plus d'une fois toutes les 2 secondes)", async () => {
    disk.files.set("images/photo.jpg", "JPG");
    refreshTreesOnFocus(1_000_000);
    await wait();
    expect(paths()).toContain("images/photo.jpg");
    disk.files.delete("images/photo.jpg");
    refreshTreesOnFocus(1_000_500); // trop tôt : ignoré
    await wait();
    expect(paths()).toContain("images/photo.jpg");
    refreshTreesOnFocus(1_003_000);
    await wait();
    expect(paths()).not.toContain("images/photo.jpg"); // un fichier supprimé à la main disparaît aussi
    expect(useStore.getState().toasts).toEqual([]); // sans bruit
  });

  it("un dossier créé ailleurs apparaît sans quitter ni retrouver la fenêtre, et un projet inchangé n'est pas redessiné", async () => {
    useStore.setState({ panes: [ROOT] });
    const stop = watchTrees(10);
    try {
      disk.files.set("nouveau/a.typ", "");
      await vi.waitFor(() => expect(paths()).toContain("nouveau"));
      const same = useStore.getState().projects[ROOT];
      const read = vi.spyOn(api, "listTree"), n = read.mock.calls.length;
      await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(n + 2));
      expect(useStore.getState().projects[ROOT]).toBe(same);
      // Une lecture ratée n'efface rien et n'arrête pas la surveillance.
      read.mockRejectedValueOnce(new Error("disque occupé"));
      disk.files.set("encore/b.typ", "");
      await vi.waitFor(() => expect(paths()).toContain("encore"));
      expect(paths()).toContain("nouveau");
      expect(useStore.getState().toasts).toEqual([]);
      vi.stubGlobal("document", { hidden: true });
      await wait();
      const m = read.mock.calls.length;
      await new Promise((r) => setTimeout(r, 60));
      expect(read.mock.calls.length).toBe(m); // fenêtre réduite
    } finally { stop(); vi.unstubAllGlobals(); useStore.setState({ panes: init.panes }); }
  });

  it("un PDF exporté dans build/ apparaît sans relancer la compilation ; une image ajoutée la relance", async () => {
    const compile = vi.spyOn(api, "compile");
    disk.files.set("build/main.pdf", "PDF");
    expect(await refreshTree(ROOT, true)).toBe(true);
    expect(paths()).toContain("build/main.pdf");
    await new Promise((r) => setTimeout(r, 400));
    expect(compile).not.toHaveBeenCalled();
    disk.files.set("photo.jpg", "JPG");
    await refreshTree(ROOT, true);
    await vi.waitFor(() => expect(compile).toHaveBeenCalled(), { timeout: 3000 });
  });

  it("une lecture partie avant, arrivée après, ne remplace pas la plus récente", async () => {
    const old = useStore.getState().projects[ROOT]!.tree;
    let late!: (t: typeof old) => void;
    vi.spyOn(api, "listTree").mockImplementationOnce(() => new Promise((r) => { late = r; }));
    const first = refreshTree(ROOT, true);
    disk.files.set("nouveau/a.typ", "");
    await refreshTree(ROOT, true);
    late(old);
    expect(await first).toBe(false);
    expect(paths()).toContain("nouveau");
  });

  it("« Nouveau fichier » propose aussi un dossier créé à l'instant ailleurs", async () => {
    disk.files.set("tout-neuf/a.typ", "");
    const made = newFile(ROOT, "");
    await vi.waitFor(() => expect(JSON.stringify(useStore.getState().modal)).toContain("tout-neuf"));
    (useStore.getState().modal as unknown as { resolve: (v: null) => void }).resolve(null);
    await made;
    useStore.setState({ modal: null });
  });
});
