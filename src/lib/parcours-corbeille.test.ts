// Page Corbeille (accueil) : supprimer un fichier, le voir dans la liste, le remettre ou l'effacer. Faux disque : src/lib/fake-api.ts.
// La vraie corbeille de Windows est essayée par crates/typhive-core/tests/recycle.rs.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { closePages, deleteEntry, openContacts, openProjectAt, openTrash, purgeTrash, restoreProject, restoreTrash } from "../actions";
import { api } from "../api";
import { ActivityBar, homeButtons, movedOrder } from "../components/Shell";
import { TrashPage, trashRoots } from "../components/Trash";
import { getProject, useStore } from "../store";
import { answerModal, installFakeApi, sleep, until, type FakeDisk } from "./fake-api";
import { PINNED_PREF } from "./pinned";
import { setLocked } from "./readonly";

const ROOT = "C:/projets/these";
let disk: FakeDisk;
const bin = async () => (await api.trashLists([ROOT]))[0]!;
const toasts = () => useStore.getState().toasts.map((x) => `${x.kind}: ${x.text}`);
const paths = () => getProject(ROOT)!.tree.map((e) => e.path);

beforeEach(async () => {
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [] });
  disk = installFakeApi({ "main.typ": "= Un", "ch/a.typ": "texte" });
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => !!getProject(ROOT)?.tree.length, "arbre chargé");
  const gone = deleteEntry(ROOT, "ch/a.typ");
  await until(() => !!useStore.getState().modal, "question");
  await answerModal(true);
  await gone;
});
afterEach(async () => { setLocked(ROOT, false); await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [] }); });

it("un fichier supprimé se remet à sa place, avec son texte", async () => {
  expect(paths()).not.toContain("ch/a.typ");
  const [x] = await bin();
  expect(x!.rel).toBe("ch/a.typ");
  await restoreTrash(ROOT, x!);
  expect(disk.files.get("ch/a.typ")).toBe("texte");
  expect(paths()).toContain("ch/a.typ");
  expect(await bin()).toEqual([]);
});

it("un fichier du même nom n'est jamais écrasé", async () => {
  disk.files.set("ch/a.typ", "nouveau");
  await restoreTrash(ROOT, (await bin())[0]!);
  expect(disk.files.get("ch/a.typ")).toBe("nouveau");
  expect(toasts().join()).toContain("existe déjà");
  expect(await bin()).toHaveLength(1);
});

it("effacer pour toujours ; en lecture seule, rien ne bouge", async () => {
  const [x] = await bin();
  setLocked(ROOT, true);
  await purgeTrash(ROOT, [x!.id]);
  await restoreTrash(ROOT, x!);
  expect(await bin()).toHaveLength(1);
  setLocked(ROOT, false);
  await purgeTrash(ROOT, [x!.id]);
  expect(await bin()).toEqual([]);
  expect(disk.files.has("ch/a.typ")).toBe(false);
});

it("projet fermé : le fichier revient sans rouvrir le projet, ni message d'erreur", async () => {
  useStore.setState({ panes: [], projects: {}, toasts: [] });
  await restoreTrash(ROOT, (await bin())[0]!);
  expect(disk.files.get("ch/a.typ")).toBe("texte");
  expect(useStore.getState().projects).toEqual({});
  expect(toasts()).toHaveLength(1);
  expect(toasts()[0]).toContain("success");
});

it("projet supprimé en entier : remis à sa place et de retour sur l'accueil ; refusé, rien n'est annoncé", async () => {
  const x = { id: "C:/$Recycle.Bin/$R1", rel: "C:\\Cours\\Thèse", deleted: 1_790_000_000 };
  const back = vi.spyOn(api, "trashProjectRestore").mockResolvedValue(x.rel);
  vi.spyOn(api, "recentList").mockResolvedValue([x.rel]);
  useStore.setState((s) => ({ toasts: [], settings: { ...s.settings, recent_projects: [] } }));
  await restoreProject(x);
  expect(back).toHaveBeenCalledWith(x.id);
  expect(useStore.getState().settings.recent_projects).toEqual([x.rel]);
  expect(toasts()).toEqual(["success: « Thèse » est revenu à sa place et sur l'accueil."]);
  back.mockRejectedValue("« C:\\Cours\\Thèse » existe déjà : renommez ou déplacez ce dossier d'abord, puis recommencez.");
  useStore.setState((s) => ({ toasts: [], settings: { ...s.settings, recent_projects: [] } }));
  await restoreProject(x);
  expect(toasts().join()).toMatch(/^error: .*existe déjà/);
  expect(useStore.getState().settings.recent_projects).toEqual([]);
});

it("projets regardés : récents et épinglés, chacun une fois", () => {
  expect(trashRoots(["C:/a", "C:/b"], { [PINNED_PREF]: ["c:\\A\\", "C:/c"] })).toEqual(["C:/a", "C:/b", "C:/c"]);
});

it("dans un projet, le bouton n'existe que si quelque chose y a été supprimé ; une autre page referme la corbeille", async () => {
  // Rendu « serveur » : React lit l'état de départ du store, on y met donc l'état du moment.
  const init = useStore.getInitialState(), saved = { ...init };
  const bar = () => { Object.assign(init, useStore.getState()); try { return renderToStaticMarkup(createElement(ActivityBar)); } finally { Object.assign(init, saved); } };
  await until(() => useStore.getState().trashCount[ROOT] === 1, "corbeille comptée");
  expect(bar()).toContain(">Corbeille<");
  useStore.setState({ readOnly: { [ROOT]: "a/b" } });
  expect(bar()).not.toContain(">Corbeille<");
  useStore.setState({ readOnly: {} });
  await restoreTrash(ROOT, (await bin())[0]!);
  await until(() => useStore.getState().trashCount[ROOT] === 0, "corbeille vide");
  expect(bar()).not.toContain(">Corbeille<");
  useStore.setState({ panes: [] });
  expect(bar()).toContain(">Corbeille<");
  openTrash();
  expect(useStore.getState().trashOpen).toBe(true);
  openContacts();
  expect(useStore.getState()).toMatchObject({ trashOpen: false, contactsOpen: true });
  openTrash();
  await openProjectAt(ROOT, 0, { remember: false });
  expect(useStore.getState().trashOpen).toBe(false);
  expect(bar()).not.toContain(">Corbeille<");
  closePages();
  expect(renderToStaticMarkup(createElement(TrashPage))).toContain("Lecture de la corbeille");
});

it("accueil : les boutons se déplacent, dans l'ordre choisi, et un bouton caché n'est jamais perdu", () => {
  expect(homeButtons({})).toEqual(["teams", "contacts", "trash", "snippets"]);
  expect(homeButtons({ homeOrder: ["trash", "inconnu", "trash", "files"] })).toEqual(["trash", "teams", "contacts", "snippets"]);
  // Sans compte GitHub, « Équipes » est caché.
  const seen = ["contacts", "trash", "snippets"];
  expect(movedOrder(seen, homeButtons({}), "snippets", 0)).toEqual(["snippets", "contacts", "trash", "teams"]);
  expect(movedOrder(seen, homeButtons({}), "contacts", 3)).toEqual(["trash", "snippets", "contacts", "teams"]);
  expect(movedOrder(seen, homeButtons({}), "trash", 1)).toEqual(["contacts", "trash", "snippets", "teams"]);
});
