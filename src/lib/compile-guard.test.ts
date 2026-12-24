// Avant d'enregistrer ou d'envoyer une version : si le document ne compile pas, Typhiv demande « êtes-vous sûr ? ».
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Diag } from "../api";
import { autoSyncTick, compileAgain, compileErrorCount, gitPush, gitSync, okDespiteErrors, requestCompile } from "../actions";
import { isGreedy } from "./typst-errors";
import { useStore, type Project } from "../store";

const ROOT = "C:/projets/rapport";
const diag = (severity: "error" | "warning"): Diag => ({ severity, message: "x", file: "main.typ", line: 1, column: 1, hints: [] } as unknown as Diag);

function setup(diagnostics: Diag[]) {
  useStore.setState({
    online: true, modal: null, toasts: [],
    projects: { [ROOT]: { root: ROOT, buffers: {}, saved: {}, git: { is_repo: true, has_remote: true, ahead: 1 }, compile: { ok: !diagnostics.length, busy: false, ms: 0, words: 0, diagnostics, pages: [], done: true } } as unknown as Project },
  });
}
async function answer(yes: boolean) {
  for (let i = 0; i < 50 && !useStore.getState().modal; i++) await new Promise((r) => setTimeout(r, 0));
  const m = useStore.getState().modal as { title?: string; resolve?: (v: boolean) => void } | null;
  expect(m?.title).toBe("Le document ne compile pas");
  useStore.setState({ modal: null });
  m!.resolve!(yes);
}

const initialSettings = useStore.getState().settings;
afterEach(() => {
  vi.restoreAllMocks();
  useStore.setState({ projects: {}, modal: null, toasts: [], panes: [], settings: initialSettings });
});

describe("version d'un document qui ne compile pas", () => {
  it("ne compte que les erreurs (pas les avertissements)", () => {
    setup([diag("error"), diag("warning"), diag("error")]);
    expect(compileErrorCount(ROOT)).toBe(2);
    setup([diag("warning")]);
    expect(compileErrorCount(ROOT)).toBe(0);
  });
  it("document sans erreur : aucune question", async () => {
    setup([diag("warning")]);
    expect(await okDespiteErrors(ROOT, "send")).toBe(true);
    expect(useStore.getState().modal).toBeNull();
  });
  it("avec erreurs : on demande, et la réponse décide", async () => {
    setup([diag("error")]);
    const p = okDespiteErrors(ROOT, "save");
    await answer(false);
    expect(await p).toBe(false);
    const q = okDespiteErrors(ROOT, "send");
    await answer(true);
    expect(await q).toBe(true);
  });
  it("« Envoyer » refusé : rien n'est envoyé sur GitHub", async () => {
    setup([diag("error")]);
    const push = vi.spyOn(api, "gitPush").mockResolvedValue("ok" as never);
    const done = gitPush(ROOT);
    await answer(false);
    await done;
    expect(push).not.toHaveBeenCalled();
  });

  it("synchronisation automatique : aucune question ne surgit, l'envoi se fait comme avant", async () => {
    setup([diag("error")]);
    vi.spyOn(api, "gitFetch").mockResolvedValue(undefined);
    vi.spyOn(api, "gitPull").mockResolvedValue({ up_to_date: true, conflicts: [], message: "" } as never);
    vi.spyOn(api, "gitStatus").mockResolvedValue({ is_repo: true, has_remote: true, ahead: 1, files: [] } as never);
    vi.spyOn(api, "gitLog").mockResolvedValue([] as never);
    vi.spyOn(api, "claimsLoad").mockResolvedValue({} as never);
    const push = vi.spyOn(api, "gitPush").mockResolvedValue("ok" as never);
    await gitSync(ROOT, { auto: true });
    expect(useStore.getState().modal).toBeNull();
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("le réglage « synchroniser toutes les N minutes » passe par le chemin automatique (sans question)", async () => {
    setup([diag("error")]);
    useStore.setState((s) => ({ panes: [ROOT], settings: { ...s.settings, auto_sync_minutes: 5, prefs: { ...s.settings.prefs, gitSimple: false } } }));
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 24 * 3600_000); // délai largement écoulé
    vi.spyOn(api, "gitFetch").mockResolvedValue(undefined);
    vi.spyOn(api, "gitPull").mockResolvedValue({ up_to_date: true, conflicts: [], message: "" } as never);
    vi.spyOn(api, "gitStatus").mockResolvedValue({ is_repo: true, has_remote: true, ahead: 1, files: [] } as never);
    vi.spyOn(api, "gitLog").mockResolvedValue([] as never);
    vi.spyOn(api, "claimsLoad").mockResolvedValue({} as never);
    const push = vi.spyOn(api, "gitPush").mockResolvedValue("ok" as never);
    await autoSyncTick();
    expect(useStore.getState().modal).toBeNull();
    expect(push).toHaveBeenCalledTimes(1);
  });
  it("bouton « Synchroniser » cliqué : la question est posée avant l'envoi", async () => {
    setup([diag("error")]);
    vi.spyOn(api, "gitFetch").mockResolvedValue(undefined);
    vi.spyOn(api, "gitPull").mockResolvedValue({ up_to_date: true, conflicts: [], message: "" } as never);
    vi.spyOn(api, "gitStatus").mockResolvedValue({ is_repo: true, has_remote: true, ahead: 1, files: [] } as never);
    vi.spyOn(api, "gitLog").mockResolvedValue([] as never);
    vi.spyOn(api, "claimsLoad").mockResolvedValue({} as never);
    const push = vi.spyOn(api, "gitPush").mockResolvedValue("ok" as never);
    const done = gitSync(ROOT);
    await answer(false);
    await done;
    expect(push).not.toHaveBeenCalled();
  });
});

describe("document arrêté parce qu'il remplissait la mémoire", () => {
  it("« Réessayer » prévient le moteur avant de recompiler ; une compilation ordinaire ne le réveille jamais", async () => {
    const calls: string[] = [];
    vi.spyOn(api, "compileRetry").mockImplementation(async () => void calls.push("réveil"));
    vi.spyOn(api, "compile").mockImplementation(async () => { calls.push("compile"); return { ok: true, superseded: false, pages: [], diagnostics: [], ms: 1, words: 0, files: [] }; });
    setup([]);
    useStore.setState((s) => ({ projects: { [ROOT]: { ...s.projects[ROOT]!, main: "main.typ", tree: [], tabs: ["main.typ"], active: "main.typ" } as unknown as Project } }));
    requestCompile(ROOT, true);
    await vi.waitFor(() => expect(calls).toEqual(["compile"]));
    await compileAgain(ROOT);
    await vi.waitFor(() => expect(calls).toEqual(["compile", "réveil", "compile"]));
  });
  it("le bandeau reconnaît les deux messages du moteur, et eux seulement", () => {
    expect(isGreedy("document stopped: it was using too much memory (a table…)")).toBe(true);
    expect(isGreedy("document not compiled: last time, it filled the memory and…")).toBe(true);
    expect(isGreedy("unknown variable: document")).toBe(false);
  });
});
