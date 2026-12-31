// Text written around the "step by step" points: goes into the block by itself, after a trial, and never against the user.
import { beforeEach, describe, expect, it, vi } from "vitest";

let pages = 3;
const trials: string[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => false,
  invoke: (cmd: string, args: { request?: { overlay: Record<string, string> } } = {}) => {
    if (cmd !== "page_image") return Promise.resolve(null);
    trials.push(args.request!.overlay["main.typ"]!);
    return pages ? Promise.resolve(["", pages]) : Promise.reject(new Error("ne compile pas"));
  },
}));
import { gather } from "../actions/gather-steps";
import { setLocked } from "./readonly";
import { emptyProject, useStore } from "../store";
import { editors, type EditorHandle } from "./bridge";
import { applyEdits } from "./steps";

const DOC = "= A\nIntro\n#pas-a-pas[\n  - un\n  #apparait(2)[- deux]\n]\n", DONE = "#pas-a-pas[\n= A\nIntro\n\n  - un\n  #apparait(2)[- deux]\n]\n";
let text = DOC, n = 0, R = "";
const req = () => ({ root: R, main: "main.typ", overlay: {} });

beforeEach(() => {
  R = `C:\\Cours\\Expo${++n}`; text = DOC; pages = 3; trials.length = 0;
  const p = emptyProject(R);
  useStore.setState((s) => ({ projects: { ...s.projects, [R]: { ...p, active: "main.typ", compile: { ...p.compile, pages: [1, 2, 3].map((i) => ({ index: i, width: 1, height: 1, hash: String(i), url: null, group: i > 1 ? 1 : undefined })) } } } }));
  editors[R] = { getText: () => text, edit: (e: Parameters<typeof applyEdits>[1]) => { text = applyEdits(text, e); } } as unknown as EditorHandle;
});

describe("toute la diapositive reste affichée", () => {
  it("le texte entre dans le bloc, une fois l'essai réussi", async () => {
    await gather(R, req());
    expect(text).toBe(DONE);
    expect(trials).toEqual([DONE]);
    await gather(R, req());
    expect(trials.length).toBe(1); // nothing left to do
  });
  it("Ctrl+Z : plus jamais de changement dans ce fichier", async () => {
    await gather(R, req());
    text = DOC;
    await gather(R, req());
    text = DOC + "suite";
    await gather(R, req());
    expect(text).toBe(DOC + "suite");
  });
  it("une page de plus ou une erreur : rien n'est touché, et l'essai n'est pas refait", async () => {
    for (const k of [5, 0]) {
      pages = k; R = `${R}-${k}`; useStore.setState((s) => ({ projects: { ...s.projects, [R]: Object.values(s.projects).at(-1)! } }));
      editors[R] = { getText: () => text, edit: () => { throw new Error("touché"); } } as unknown as EditorHandle;
      trials.length = 0;
      await gather(R, req()); await gather(R, req());
      expect([text, trials.length]).toEqual([DOC, 1]);
    }
  });
  it("frappe pendant l'essai, ou projet en lecture seule : rien", async () => {
    const running = gather(R, req());
    text = DOC + "x";
    await running;
    expect(text).toBe(DOC + "x");
    text = DOC; setLocked(R, true);
    await gather(R, req());
    expect(text).toBe(DOC);
  });
});
