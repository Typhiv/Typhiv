// Full paths through the file manager and the tabs, end to end in the interface, with a fake
// in-memory disk behind the same commands as the application (src/lib/fake-api.ts). The real delays
// (automatic save 0.8 s after the last keystroke) are kept: that is where the defects hide.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeAllTabs, closeTab, deleteEntry, importDropped, moveEntry, newFile, newFolder, openFile, openProjectAt, removeEntries, renameEntry, replacePicture, saveAll, setActive, setBuffer, setMainFile, reloadAll } from "../actions";
import { api } from "../api";
import { editors, type EditorHandle } from "./bridge";
import { dirtyPaths, getProject, useStore } from "../store";
import { answerModal, installFakeApi, installMemoryStorage, sleep, until, type FakeDisk } from "./fake-api";

const ROOT = "C:/projets/memoire";
let disk: FakeDisk;
const initialSettings = useStore.getState().settings;
const p = () => getProject(ROOT)!;
const toasts = () => useStore.getState().toasts.map((t) => `${t.kind}: ${t.text}`);

async function open(files: Record<string, string>) {
  disk = installFakeApi(files);
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => !!getProject(ROOT)?.tree.length, "arbre du projet chargé");
}

beforeEach(() => {
  installMemoryStorage();
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], online: true, settings: { ...initialSettings, autosave: true } });
});
afterEach(async () => {
  await sleep(50);
  vi.restoreAllMocks();
  useStore.setState({ panes: [], projects: {}, modal: null, toasts: [], settings: initialSettings });
});

describe("tout fermer", () => {
  it("enregistre puis ferme tout ; « Rouvrir » ramène les fichiers ; un fichier impossible à enregistrer reste si on le garde", async () => {
    await open({ "main.typ": "= Titre\n", "a.typ": "A", "b.typ": "B" });
    await openFile(ROOT, "a.typ");
    await openFile(ROOT, "b.typ");
    setActive(ROOT, "a.typ");
    setBuffer(ROOT, "a.typ", "A tapé à l'instant");
    await closeAllTabs(ROOT);
    expect(p().tabs).toEqual([]);
    expect(p().active).toBeNull();
    expect(disk.files.get("a.typ")).toBe("A tapé à l'instant");
    useStore.getState().toasts.at(-1)!.action!.run();
    await until(() => p().tabs.length === 3 && p().active === "a.typ", "fichiers rouverts");
    expect(p().buffers["a.typ"]).toBe("A tapé à l'instant");

    setBuffer(ROOT, "b.typ", "B non enregistrable");
    disk.failWrite.add("b.typ");
    const closing = closeAllTabs(ROOT);
    await until(() => useStore.getState().modal?.type === "confirm", "question avant de perdre le texte");
    answerModal(false);
    await closing;
    expect(p().tabs).toEqual(["b.typ"]);
    expect(p().buffers["b.typ"]).toBe("B non enregistrable");
    disk.failWrite.clear();
  });
});

describe("ouvrir, écrire, enregistrer", () => {
  it("ouvrir le dossier ouvre le fichier principal ; une frappe est enregistrée seule moins d'une seconde après", async () => {
    await open({ "main.typ": "= Titre\n", "chapitres/intro.typ": "Intro" });
    expect(p().main).toBe("main.typ");
    expect(p().tabs).toEqual(["main.typ"]);
    expect(p().buffers["main.typ"]).toBe("= Titre\n");
    setBuffer(ROOT, "main.typ", "= Titre\nBonjour");
    expect(dirtyPaths(p())).toEqual(["main.typ"]);
    await until(() => disk.files.get("main.typ") === "= Titre\nBonjour", "enregistrement automatique", 2000);
    expect(dirtyPaths(p())).toEqual([]);
  });

  it("frappe rapide : une seule écriture à la fin, et c'est toujours le dernier texte qui reste sur le disque", async () => {
    await open({ "main.typ": "" });
    let text = "";
    for (let i = 0; i < 40; i++) {
      text += "abcdefghij"[i % 10];
      setBuffer(ROOT, "main.typ", text);
      await sleep(i % 7 === 0 ? 30 : 2);
    }
    await until(() => disk.files.get("main.typ") === text, "dernier texte enregistré", 3000);
    expect(disk.writes.length).toBeLessThanOrEqual(2);
    // Concurrent explicit saves (Ctrl+S repeated while typing): the disk ends up with the last text
    const saves: Promise<boolean>[] = [];
    for (let i = 0; i < 10; i++) {
      text += i;
      setBuffer(ROOT, "main.typ", text);
      saves.push(saveAll(ROOT));
    }
    expect((await Promise.all(saves)).every(Boolean)).toBe(true);
    expect(disk.files.get("main.typ")).toBe(text);
    expect(disk.writes.at(-1)?.[1]).toBe(text);
  });

  it("écriture impossible : erreur affichée, le texte reste en mémoire (non enregistré), et fermer l'onglet demande confirmation", async () => {
    await open({ "main.typ": "A", "notes.typ": "N" });
    await openFile(ROOT, "notes.typ");
    disk.failWrite.add("notes.typ");
    setBuffer(ROOT, "notes.typ", "N modifié");
    expect(await saveAll(ROOT)).toBe(false);
    expect(toasts().some((t) => t.startsWith("error:") && t.includes("accès refusé"))).toBe(true);
    expect(p().buffers["notes.typ"]).toBe("N modifié");
    expect(dirtyPaths(p())).toEqual(["notes.typ"]);
    // Closing: we ask; "no" keeps the tab and the text
    const closing = closeTab(ROOT, "notes.typ");
    const m = await answerModal(false);
    expect(m.title).toBe("Fichier non enregistré");
    await closing;
    expect(p().tabs).toContain("notes.typ");
    expect(p().buffers["notes.typ"]).toBe("N modifié");
    // The disk becomes accessible again: the next save goes through
    disk.failWrite.clear();
    expect(await saveAll(ROOT)).toBe(true);
    expect(disk.files.get("notes.typ")).toBe("N modifié");
    await closeTab(ROOT, "notes.typ");
    expect(p().tabs).toEqual(["main.typ"]);
  });
});

describe("renommer, déplacer, supprimer pendant qu'on écrit", () => {
  it("supprimer un fichier juste après avoir tapé dans un autre ne perd pas la frappe", async () => {
    await open({ "main.typ": "Début", "brouillon.typ": "x" });
    setBuffer(ROOT, "main.typ", "Début et la suite tapée à l'instant");
    // Less than 0.8 s later (before the automatic save): deletion of another file
    const del = deleteEntry(ROOT, "brouillon.typ");
    await answerModal(true);
    await del;
    expect(disk.files.has("brouillon.typ")).toBe(false);
    expect(p().buffers["main.typ"]).toBe("Début et la suite tapée à l'instant");
    await until(() => disk.files.get("main.typ") === "Début et la suite tapée à l'instant", "frappe enregistrée", 2000);
  });

  it("supprimer plusieurs fichiers (fenêtre « fichiers inutilisés ») juste après une frappe ne la perd pas non plus", async () => {
    await open({ "main.typ": "Début", "a.png": "", "b.png": "" });
    setBuffer(ROOT, "main.typ", "Début, suite");
    expect(await removeEntries(ROOT, ["a.png", "b.png"])).toEqual(["a.png", "b.png"]);
    expect(p().buffers["main.typ"]).toBe("Début, suite");
    await until(() => disk.files.get("main.typ") === "Début, suite", "frappe enregistrée", 2000);
  });

  it("supprimer = mettre à la corbeille de l'ordinateur ; « Annuler » ne touche à rien", async () => {
    await open({ "main.typ": "M", "brouillon.typ": "x", "vieux.typ": "v" });
    const no = deleteEntry(ROOT, "vieux.typ");
    const q = (await answerModal(false)) as unknown as { title: string; message: string; confirm: string };
    await no;
    expect(q.title).toBe("Mettre à la corbeille");
    expect(q.message).toContain("bouton Corbeille");
    expect(disk.files.has("vieux.typ")).toBe(true);
    expect(disk.calls).not.toContain("deleteEntry");

    const yes = deleteEntry(ROOT, "brouillon.typ");
    await answerModal(true);
    await yes;
    expect(disk.trash).toEqual(["brouillon.typ"]);
    expect(disk.files.has("brouillon.typ")).toBe(false);
  });

  it("corbeille refusée (clé USB, disque réseau) : on demande avant de supprimer définitivement", async () => {
    await open({ "main.typ": "M", "garder.typ": "g", "jeter.typ": "j" });
    disk.trashRefused = true;
    const keep = deleteEntry(ROOT, "garder.typ");
    await answerModal(true); // "Move to trash"
    const q = (await answerModal(false)) as unknown as { title: string; message: string }; // "Delete permanently?" → no
    await keep;
    expect(q.title).toBe("Supprimer définitivement ?");
    expect(q.message).toContain("pas de corbeille sur ce disque");
    expect(q.message).toContain("« garder.typ » ne pourra pas aller à la corbeille");
    expect(disk.files.has("garder.typ")).toBe(true);
    expect(useStore.getState().toasts.some((x) => /corbeille/.test(x.text))).toBe(false); // a "no" is not an error

    const go = deleteEntry(ROOT, "jeter.typ");
    await answerModal(true);
    await answerModal(true);
    await go;
    expect(disk.files.has("jeter.typ")).toBe(false);
    expect(disk.trash).toEqual([]);
  });

  it("plusieurs fichiers et corbeille refusée : une seule question pour toute la sélection", async () => {
    await open({ "main.typ": "M", "a.png": "", "b.png": "", "c.png": "", "d.png": "", "e.png": "" });
    disk.trashRefused = true;
    const r0 = removeEntries(ROOT, ["d.png", "e.png"]);
    await answerModal(false);
    expect(await r0).toEqual([]);
    expect(disk.files.has("d.png") && disk.files.has("e.png")).toBe(true);

    const r = removeEntries(ROOT, ["a.png", "b.png", "c.png"]);
    const q = (await answerModal(true)) as unknown as { message: string };
    expect(q.message).toContain("« 3 fichiers » ne pourra pas aller à la corbeille");
    expect(await r).toEqual(["a.png", "b.png", "c.png"]);
    expect(useStore.getState().modal).toBeNull();
    expect(["a.png", "b.png", "c.png"].some((f) => disk.files.has(f))).toBe(false);
  });

  it("renommer un autre fichier juste après une frappe ne la perd pas", async () => {
    await open({ "main.typ": "Début", "chap.typ": "C" });
    setBuffer(ROOT, "main.typ", "Début modifié");
    const r = renameEntry(ROOT, "chap.typ");
    await answerModal("chapitres/chap.typ");
    await r;
    expect(disk.files.has("chapitres/chap.typ")).toBe(true);
    expect(p().buffers["main.typ"]).toBe("Début modifié");
    expect(disk.files.get("main.typ")).toBe("Début modifié");
  });

  it("renommer « code.typ » en « code » (extension oubliée) : l'extension est gardée, avec un message", async () => {
    await open({ "main.typ": '#include "code.typ"', "code.typ": "C" });
    await openFile(ROOT, "code.typ");
    const r = renameEntry(ROOT, "code.typ");
    await answerModal("code");
    await r;
    expect(disk.files.has("code")).toBe(false);
    expect(disk.files.get("code.typ")).toBe("C");
    expect(p().active).toBe("code.typ");
    expect(useStore.getState().toasts.some((t) => t.kind === "info" && t.text.includes("« code.typ »"))).toBe(true);
    // A real new name without an extension: the extension follows too (updating the #include lines is done by the
    // Rust engine and tested there; the fake disk does not simulate it)
    const r2 = renameEntry(ROOT, "code.typ");
    await answerModal("chapitres/annexe");
    await r2;
    expect(disk.files.get("chapitres/annexe.typ")).toBe("C");
    expect(p().active).toBe("chapitres/annexe.typ");
  });

  it("un fichier déjà sans extension se renomme en « code.typ » ; un dossier ne reçoit jamais d'extension", async () => {
    await open({ "main.typ": "M", "code": "C", "images/a.png": "" });
    const r = renameEntry(ROOT, "code");
    await answerModal("code.typ");
    await r;
    expect(disk.files.get("code.typ")).toBe("C");
    const r2 = renameEntry(ROOT, "images");
    await answerModal("figures");
    await r2;
    expect(disk.files.has("figures/a.png")).toBe(true);
    expect(useStore.getState().toasts.some((t) => t.text.includes("L'extension a été gardée") && t.text.includes("figures"))).toBe(false);
  });

  it("un fichier ouvert renommé : son onglet, son texte non enregistré et le fichier principal suivent ; « Annuler » remet tout", async () => {
    await open({ "main.typ": "M", "chap.typ": "C" });
    await openFile(ROOT, "chap.typ");
    setBuffer(ROOT, "chap.typ", "C modifié");
    const r = renameEntry(ROOT, "chap.typ");
    await answerModal("parties/chap1.typ");
    await r;
    expect(p().tabs).toEqual(["main.typ", "parties/chap1.typ"]);
    expect(p().active).toBe("parties/chap1.typ");
    expect(p().buffers["parties/chap1.typ"]).toBe("C modifié");
    expect(disk.files.get("parties/chap1.typ")).toBe("C modifié");
    // Undo (button of the message)
    const undo = useStore.getState().toasts.find((t) => t.action?.label === "Annuler");
    expect(undo).toBeDefined();
    undo!.action!.run();
    await until(() => disk.files.has("chap.typ"), "annulation");
    await until(() => p().tabs.includes("chap.typ"), "onglet revenu");
    expect(p().buffers["chap.typ"]).toBe("C modifié");
    // The renamed main file remains the main file
    const r2 = renameEntry(ROOT, "main.typ");
    await answerModal("these.typ");
    await r2;
    expect(p().main).toBe("these.typ");
  });

  it("supprimer un dossier ferme les onglets des fichiers qu'il contenait", async () => {
    await open({ "main.typ": "M", "annexes/a.typ": "A", "annexes/b.typ": "B", "autres/c.typ": "C" });
    await openFile(ROOT, "annexes/a.typ");
    await openFile(ROOT, "autres/c.typ");
    await openFile(ROOT, "annexes/b.typ");
    const del = deleteEntry(ROOT, "annexes");
    await answerModal(true);
    await del;
    expect(p().tabs).toEqual(["main.typ", "autres/c.typ"]);
    expect(Object.keys(p().buffers).sort()).toEqual(["autres/c.typ", "main.typ"]);
    expect(p().active === "main.typ" || p().active === "autres/c.typ").toBe(true);
  });

  it("le fichier principal et les consignes de l'IA ne se suppriment pas", async () => {
    await open({ "main.typ": "M", "settings/consignes-ia.md": "Sois bref." });
    await deleteEntry(ROOT, "main.typ");
    expect(disk.files.has("main.typ")).toBe(true);
    await deleteEntry(ROOT, "settings/consignes-ia.md");
    expect(disk.files.has("settings/consignes-ia.md")).toBe(true);
    expect(await removeEntries(ROOT, ["main.typ", "settings/consignes-ia.md"])).toEqual([]);
    expect(useStore.getState().modal).toBeNull();
    // Renaming the instructions to another name: refused; moving them: allowed
    const r = renameEntry(ROOT, "settings/consignes-ia.md");
    await answerModal("settings/notes.md");
    await r;
    expect(disk.files.has("settings/consignes-ia.md")).toBe(true);
    const r2 = renameEntry(ROOT, "settings/consignes-ia.md");
    await answerModal("consignes-ia.md");
    await r2;
    expect(disk.files.get("consignes-ia.md")).toBe("Sois bref.");
  });
});

describe("créer", () => {
  it("nouveau fichier : « .typ » ajouté si besoin, ouvert tout de suite ; un nom déjà pris est refusé proprement", async () => {
    await open({ "main.typ": "M" });
    const a = newFile(ROOT, "chapitres");
    await answerModal("conclusion");
    await a;
    expect(disk.files.get("chapitres/conclusion.typ")).toBe("= Nouveau fichier\n");
    expect(p().active).toBe("chapitres/conclusion.typ");
    const b = newFile(ROOT, "chapitres");
    await answerModal("conclusion.typ");
    await b;
    expect(toasts().some((t) => t.includes("existe déjà"))).toBe(true);
    expect(disk.files.get("chapitres/conclusion.typ")).toBe("= Nouveau fichier\n");
    const c = newFile(ROOT, "");
    await answerModal("notes.md");
    await c;
    expect(disk.files.get("notes.md")).toBe("");
    // Window closed without a name: nothing
    const n = disk.files.size;
    const d = newFile(ROOT, "");
    await answerModal(null);
    await d;
    expect(disk.files.size).toBe(n);
  });
});

describe("dossiers fermés au départ, et création au bon endroit", () => {
  it("un projet s'ouvre avec tous ses dossiers fermés, même s'ils étaient ouverts la dernière fois", async () => {
    await open({ "main.typ": "M", "chapitres/intro.typ": "I", "chapitres/annexes/a.typ": "A" });
    expect([...p().collapsed].sort()).toEqual(["chapitres", "chapitres/annexes"]);
    const { updateProject } = await import("../store");
    updateProject(ROOT, { collapsed: [], selectedDir: "chapitres" });
    const { saveSession } = await import("./session");
    saveSession(ROOT, { tabs: ["main.typ"], active: "main.typ", compileMode: "main", view: "code" });
    useStore.setState({ panes: [], projects: {} });
    await openProjectAt(ROOT, 0, { remember: false });
    expect(p().view).toBe("code"); // the rest is found again
    expect([...p().collapsed].sort()).toEqual(["chapitres", "chapitres/annexes"]);
    expect(p().selectedDir).toBe("");
  });

  it("la fenêtre « Nouveau fichier » propose la racine et tous les dossiers ; le dossier choisi s'ouvre pour montrer le fichier", async () => {
    await open({ "main.typ": "M", "chapitres/intro.typ": "I", "chapitres/annexes/a.typ": "A", "images/x.txt": "" });
    const a = newFile(ROOT, "");
    await until(() => !!useStore.getState().modal, "fenêtre ouverte");
    const m = useStore.getState().modal as unknown as { folder: string; folders: string[]; resolve: (v: string | null, d?: string) => void };
    expect([m.folder, ...m.folders]).toEqual(["", "chapitres", "chapitres/annexes", "images"]);
    useStore.setState({ modal: null });
    m.resolve("b", "chapitres/annexes");
    await a;
    expect(disk.files.has("chapitres/annexes/b.typ")).toBe(true);
    expect(p().collapsed).toEqual(["images"]);
    // Starting from a folder (＋ button of the line), one can still go back to the root.
    const b = newFile(ROOT, "chapitres");
    await until(() => !!useStore.getState().modal, "fenêtre ouverte");
    const n = useStore.getState().modal as unknown as typeof m;
    expect(n.folder).toBe("chapitres");
    useStore.setState({ modal: null });
    n.resolve("notes", "");
    await b;
    expect(disk.files.has("notes.typ")).toBe(true);
  });
});

describe("relire le disque", () => {
  it("après une récupération (le disque a changé) les onglets montrent le nouveau texte ; sinon la frappe en cours est gardée", async () => {
    await open({ "main.typ": "v1", "b.typ": "b1" });
    await openFile(ROOT, "b.typ");
    setActive(ROOT, "main.typ");
    const rev = p().rev["main.typ"] ?? 0;
    disk.files.set("main.typ", "v2 venue de GitHub");
    await reloadAll(ROOT);
    expect(p().buffers["main.typ"]).toBe("v2 venue de GitHub");
    expect(p().rev["main.typ"]).toBe(rev + 1);
    // File gone from the disk: its tab closes
    disk.files.delete("b.typ");
    await reloadAll(ROOT);
    expect(p().tabs).toEqual(["main.typ"]);
    // Typing not saved yet, file unchanged on disk: the typing stays
    setBuffer(ROOT, "main.typ", "v2 venue de GitHub + ma phrase");
    await reloadAll(ROOT);
    expect(p().buffers["main.typ"]).toBe("v2 venue de GitHub + ma phrase");
  });
});

describe("importer, dossiers, fichier principal", () => {
  it("nouveau dossier choisi puis fichiers glissés dedans ; « Insérer dans le code » écrit le chemin vu du fichier ouvert", async () => {
    await open({ "main.typ": "M", "chapitres/intro.typ": "I" });
    const f = newFolder(ROOT, "chapitres");
    await answerModal("figures/");
    await f;
    expect(p().selectedDir).toBe("chapitres/figures");
    vi.mocked(api.importPaths).mockImplementation((async (_r: string, dest: string, src: string[]) => src.map((s) => {
      const name = s.split(/[\\/]/).pop()!;
      disk.files.set(`${dest}/${name}`, "");
      return `${dest}/${name}`;
    })) as never);
    const inserted: string[] = [];
    editors[ROOT] = { insert: (t: string) => inserted.push(t), getText: () => "", offset: () => 0 } as unknown as EditorHandle;
    await openFile(ROOT, "chapitres/intro.typ");
    await importDropped(["C:\\Users\\moi\\Images\\carte.png"]);
    expect(vi.mocked(api.importPaths).mock.calls.at(-1)).toEqual([ROOT, "chapitres/figures", ["C:\\Users\\moi\\Images\\carte.png"]]);
    const t = useStore.getState().toasts.at(-1)!;
    expect(t.text).toBe("1 fichier(s) importé(s) dans chapitres/figures/");
    t.action!.run();
    // Typst reads the path from the folder of chapitres/intro.typ
    expect(inserted).toEqual(["#image(\"figures/carte.png\", width: 80%)\n"]);
    delete editors[ROOT];
  });

  it("aucun dossier choisi : les images vont dans assets/, les .typ à la racine", async () => {
    await open({ "main.typ": "M" });
    vi.mocked(api.importPaths).mockResolvedValue([] as never);
    await importDropped(["C:/a.png", "C:/b.typ"]);
    await importDropped(["C:/c.typ"]);
    expect(vi.mocked(api.importPaths).mock.calls.map((c) => c[1])).toEqual(["assets", ""]);
  });

  it("déplacer pendant qu'un fichier refuse d'être enregistré : rien ne bouge (les références réécrites écraseraient la frappe)", async () => {
    await open({ "main.typ": "#image(\"logo.png\")\n", "logo.png": "" });
    disk.failWrite.add("main.typ");
    setBuffer(ROOT, "main.typ", "#image(\"logo.png\")\nMa frappe\n");
    await moveEntry(ROOT, "logo.png", "images");
    expect(disk.files.has("logo.png")).toBe(true);
    expect(p().buffers["main.typ"]).toBe("#image(\"logo.png\")\nMa frappe\n");
    expect(toasts().some((t) => t.startsWith("error:") && t.includes("rien n'a été déplacé"))).toBe(true);
    // Disk working again: the move happens; dragging a folder into itself: ignored
    disk.failWrite.clear();
    await moveEntry(ROOT, "logo.png", "images");
    expect(disk.files.has("images/logo.png")).toBe(true);
    const n = vi.mocked(api.renameEntry).mock.calls.length;
    await moveEntry(ROOT, "images", "images");
    await moveEntry(ROOT, "images", "images/sous");
    expect(vi.mocked(api.renameEntry).mock.calls.length).toBe(n);
  });

  it("choisir le fichier principal : l'aperçu repasse sur le fichier principal", async () => {
    await open({ "main.typ": "M", "these.typ": "T" });
    await setMainFile(ROOT, "these.typ");
    expect(p().main).toBe("these.typ");
    expect(p().compileMode).toBe("main");
    expect(toasts().at(-1)).toBe("success: « these.typ » est maintenant le fichier principal");
  });
});

describe("remplacer une image ou un PDF", () => {
  const choose = (f: string | null) => { vi.mocked(api.fileDialog).mockResolvedValue((f ? [f] : null) as never); };

  it("même format : même nom, code inchangé, image relue et ancien fichier à la corbeille", async () => {
    await open({ "main.typ": '#image("figures/a.png")', "figures/a.png": "ancien" });
    await openFile(ROOT, "figures/a.png");
    const rev = p().rev["figures/a.png"] ?? 0;
    choose("D:/Photos/vacances.png");
    await replacePicture(ROOT, "figures/a.png");
    expect(disk.files.get("figures/a.png")).toBe("contenu de D:/Photos/vacances.png");
    expect(disk.files.get("main.typ")).toBe('#image("figures/a.png")');
    expect(p().active).toBe("figures/a.png");
    expect(p().rev["figures/a.png"]).toBe(rev + 1);
    expect(disk.trash).toContain("figures/a.png");
  });

  it("autre format : l'onglet suit et le code ouvert est relu, sans perdre une frappe", async () => {
    await open({ "main.typ": '#image("figures/a.png")', "figures/a.png": "ancien" });
    await openFile(ROOT, "main.typ");
    setBuffer(ROOT, "main.typ", '#image("figures/a.png")\nnouvelle ligne');
    await openFile(ROOT, "figures/a.png");
    choose("D:/schema.pdf");
    await replacePicture(ROOT, "figures/a.png");
    expect(p().active).toBe("figures/a.pdf");
    expect(p().tabs).not.toContain("figures/a.png");
    expect(p().buffers["main.typ"]).toBe('#image("figures/a.pdf")\nnouvelle ligne');
  });

  it("choix annulé : rien ; corbeille refusée : demandé, et un refus ne change rien", async () => {
    await open({ "main.typ": "M", "a.png": "ancien" });
    choose(null);
    await replacePicture(ROOT, "a.png");
    expect(disk.files.get("a.png")).toBe("ancien");
    disk.trashRefused = true;
    choose("D:/b.png");
    const r = replacePicture(ROOT, "a.png");
    await answerModal(null);
    await r;
    expect(disk.files.get("a.png")).toBe("ancien");
    disk.trashRefused = false;
  });
});
