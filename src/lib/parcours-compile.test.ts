// Compilation pendant la frappe, côté interface : départ rapide, erreurs montrées seulement après une pause.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openProjectAt, requestCompile } from "../actions";
import { api } from "../api";
import { getProject, updateProject, useStore } from "../store";
import { installFakeApi, sleep, until } from "./fake-api";

const ROOT = "C:/projets/rapide";
const initial = useStore.getState().settings;
const good = { ok: true, superseded: false, pages: [], ms: 5, words: 1, diagnostics: [] };
const bad = { ...good, ok: false, diagnostics: [{ severity: "error", file: "main.typ", line: 1, column: 1, end_line: 1, end_column: 1, message: "unclosed delimiter", hints: [] }] };
const errors = () => getProject(ROOT)!.compile.diagnostics.length;

beforeEach(async () => {
  installFakeApi({ "main.typ": "= A\n" });
  vi.mocked(api.compile).mockResolvedValue(good as never);
  useStore.setState({ panes: [], focus: 0, projects: {}, modal: null, toasts: [], settings: initial });
  await openProjectAt(ROOT, 0, { remember: false });
  await until(() => !!getProject(ROOT)?.compile.done && !getProject(ROOT)!.compile.busy, "première compilation");
  updateProject(ROOT, (q) => ({ compile: { ...q.compile, ms: 5 } }));
  vi.mocked(api.compile).mockClear();
});
afterEach(async () => { await sleep(30); vi.restoreAllMocks(); useStore.setState({ panes: [], projects: {}, modal: null, toasts: [] }); });

it("document rapide : la compilation part bien avant l'ancien délai de 250 ms, et une rafale de lettres n'en lance qu'une", async () => {
  const start = Date.now();
  for (let i = 0; i < 5; i++) requestCompile(ROOT);
  await until(() => vi.mocked(api.compile).mock.calls.length === 1, "compilation");
  expect(Date.now() - start).toBeLessThan(230);
  await sleep(120);
  expect(api.compile).toHaveBeenCalledTimes(1);
});

it("formule à moitié écrite : l'erreur attend une pause ; si la phrase est finie avant, elle n'apparaît jamais", async () => {
  vi.mocked(api.compile).mockResolvedValueOnce(bad as never);
  requestCompile(ROOT);
  await until(() => vi.mocked(api.compile).mock.calls.length === 1, "compilation");
  await sleep(60);
  expect(errors()).toBe(0);
  requestCompile(ROOT); // la parenthèse est refermée
  await sleep(500);
  expect(errors()).toBe(0);
  vi.mocked(api.compile).mockResolvedValue(bad as never);
  requestCompile(ROOT);
  await until(() => errors() === 1, "erreur montrée après la pause");
  expect(getProject(ROOT)!.compile.busy).toBe(false);
});

it("Ctrl+S ou ouverture : l'erreur est montrée tout de suite", async () => {
  await sleep(400);
  vi.mocked(api.compile).mockResolvedValue(bad as never);
  const start = Date.now();
  requestCompile(ROOT, true);
  await until(() => errors() === 1, "erreur");
  expect(Date.now() - start).toBeLessThan(250);
});
