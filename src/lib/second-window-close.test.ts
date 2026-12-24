// La deuxième fenêtre (aperçu seul, présentateur) se ferme avec son projet, et avec Typhiv.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const w = vi.hoisted(() => ({ open: new Map<string, string>(), log: [] as string[], created: [] as (() => void)[], gone: [] as (() => void)[], slow: false, stuck: false }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: () => Promise.resolve(null) }));
vi.mock("@tauri-apps/api/event", () => ({ emit: async () => undefined, listen: async () => () => undefined }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ destroy: async () => { w.log.push("main"); }, close: async () => undefined, onCloseRequested: async () => () => undefined }) }));
vi.mock("@tauri-apps/api/webviewWindow", () => {
  class WebviewWindow {
    constructor(public label: string, o: { url: string }) {
      const ready = () => { w.open.set(label, o.url); };
      if (w.slow) w.created.push(ready); else ready();
    }
    once(ev: string, f: () => void) { if (ev === "tauri://created" && w.slow) w.created.push(f); if (ev === "tauri://destroyed") w.gone.push(f); return Promise.resolve(() => undefined); }
    destroy() { if (w.stuck) return new Promise(() => undefined); w.open.delete(this.label); w.log.push(this.label); return Promise.resolve(); }
    static async getByLabel(label: string) { return w.open.has(label) ? { destroy: () => WebviewWindow.prototype.destroy.call({ label }) } : null; }
  }
  return { WebviewWindow };
});

import { closePane } from "../actions";
import { announcePresent, openSecondWindow, usePresenter, watchSecondWindows } from "../actions/windows";
import { emptyProject, useStore } from "../store";
import { installFakeApi } from "./fake-api";

const A = "C:/Projets/a", B = "C:/Projets/b";
const init = useStore.getState();
watchSecondWindows();

describe("fermer la deuxième fenêtre", () => {
  beforeEach(() => {
    installFakeApi({ "main.typ": "= A\n" });
    w.open.clear(); w.log.length = 0; w.created.length = 0; w.slow = false; w.stuck = false;
    useStore.setState({ panes: [A, B], focus: 0, projects: { [A]: emptyProject(A), [B]: emptyProject(B) } });
  });
  afterEach(() => useStore.setState({ panes: init.panes, projects: init.projects, modal: null }));

  it("fermer un autre projet la laisse ouverte, fermer le sien la ferme", async () => {
    await openSecondWindow("preview", A);
    await openSecondWindow("slides", A);
    closePane(1);
    await new Promise((r) => setTimeout(r, 10));
    expect([...w.open.keys()]).toEqual(["apercu", "diapositives"]);
    closePane(0);
    await vi.waitFor(() => expect(w.open.size).toBe(0));
  });

  it("rouverte pour un autre projet, elle suit celui-là", async () => {
    await openSecondWindow("preview", A);
    await openSecondWindow("preview", B);
    closePane(0); // A
    await new Promise((r) => setTimeout(r, 10));
    expect(w.open.has("apercu")).toBe(true);
    closePane(0); // B
    await vi.waitFor(() => expect(w.open.size).toBe(0));
  });

  it("projet fermé pendant que la fenêtre s'ouvre : elle se ferme dès qu'elle existe", async () => {
    w.slow = true;
    await openSecondWindow("preview", A);
    closePane(0);
    await new Promise((r) => setTimeout(r, 10));
    for (const f of w.created) f();
    await vi.waitFor(() => expect(w.log).toContain("apercu"));
    expect(w.open.size).toBe(0);
  });

  it("quitter la présentation ferme la fenêtre des diapositives, pas l'aperçu seul, et on peut la rouvrir", async () => {
    const msg = (root: string, on: boolean) => ({ root, i: 0, n: 3, on });
    announcePresent(msg(A, true));
    await openSecondWindow("preview", A);
    await openSecondWindow("slides", A);
    expect(usePresenter.getState()).toEqual({ root: A, open: true }); // Typhiv devient l'écran du présentateur
    announcePresent({ ...msg(A, true), i: 1 });
    announcePresent(msg(B, false)); // un autre projet
    await new Promise((r) => setTimeout(r, 10));
    expect([...w.open.keys()]).toEqual(["apercu", "diapositives"]);
    announcePresent(msg(A, false));
    await vi.waitFor(() => expect([...w.open.keys()]).toEqual(["apercu"]));
    expect(usePresenter.getState().root).toBeNull();
    announcePresent(msg(A, true));
    await openSecondWindow("slides", A);
    expect(w.open.has("diapositives")).toBe(true);
  });

  it("fenêtre des diapositives fermée à la main : la présentation continue chez le présentateur, et quitter remet Typhiv comme avant", async () => {
    w.gone.length = 0;
    announcePresent({ root: A, i: 0, n: 3, on: true });
    await openSecondWindow("slides", A);
    for (const f of w.gone) f(); // annonce en retard d'une fenêtre d'avant : celle-ci est toujours là
    await new Promise((r) => setTimeout(r, 350));
    expect(usePresenter.getState()).toEqual({ root: A, open: true });
    w.open.delete("diapositives");
    for (const f of w.gone) f();
    await vi.waitFor(() => expect(usePresenter.getState()).toEqual({ root: A, open: false }));
    announcePresent({ root: A, i: 0, n: 3, on: false });
    expect(usePresenter.getState().root).toBeNull();
  });

  it("présentation quittée pendant que la fenêtre des diapositives s'ouvre : elle se ferme dès qu'elle existe", async () => {
    w.slow = true;
    announcePresent({ root: A, i: 0, n: 3, on: true });
    await openSecondWindow("slides", A);
    announcePresent({ root: A, i: 0, n: 3, on: false });
    await new Promise((r) => setTimeout(r, 10));
    for (const f of w.created) f();
    await vi.waitFor(() => expect(w.log).toContain("diapositives"));
    expect(w.open.size).toBe(0);
  });

  it("quitter Typhiv la ferme avant la fenêtre principale, même si elle ne répond plus", async () => {
    // Module neuf à chaque fois : « en train de fermer » y est retenu.
    for (const stuck of [false, true]) {
      vi.resetModules();
      w.log.length = 0;
      const app = await import("../actions"), st = await import("../store"), win = await import("../actions/windows");
      (await import("./fake-api")).installFakeApi({ "main.typ": "= A\n" });
      st.useStore.setState({ panes: [A], focus: 0, projects: { [A]: st.emptyProject(A) } });
      await win.openSecondWindow("preview", A);
      st.useStore.setState({ panes: [] });
      w.stuck = stuck;
      await app.quitSafely();
      expect(w.log).toEqual(stuck ? ["main"] : ["apercu", "main"]);
    }
  });
});
