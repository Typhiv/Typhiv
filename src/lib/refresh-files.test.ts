// Fichier ajouté à la main dans le dossier du projet (image collée avec l'explorateur…) : il doit apparaître dans Typhive.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installFakeApi, type FakeDisk } from "./fake-api";
import { refreshTreesOnFocus, reloadFiles } from "../actions";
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

  it("revenir dans Typhive relit tout seul les projets ouverts (pas plus d'une fois toutes les 2 secondes)", async () => {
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
});
