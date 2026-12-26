// Rendering of a suggested change, on hover (requested by the user on 25 Dec 2026).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closePeek, HIDE_MS, holdPeek, peekProposal, proposalView, SHOW_MS, withProposals } from "../actions";
import { api, type ProposalView } from "../api";
import { placePeek } from "../components/ProposalPeek";
import { useStore } from "../store";
import { addReviews, clearReviews } from "./ai-review";
import { editors } from "./bridge";

const ok: ProposalView = { error: null, total: 3, changed: [2], page: 2, width: 400, height: 225, image: { kind: "svg", data: "<svg/>" } };
const bad: ProposalView = { ...ok, image: null, error: { severity: "error", file: null, line: 1, column: 1, end_line: 1, end_column: 1, message: "unknown variable: x", hints: [] } };

describe("texte avec les propositions", () => {
  it("chacune à sa place, et la nôtre retrouvée après celles d'avant", () => {
    const doc = "un deux trois";
    const list = [{ key: "b", from: 8, to: 13, insert: "3" }, { key: "a", from: 0, to: 2, insert: "premier" }];
    const r = withProposals(doc, list, "b");
    expect(r.text).toBe("premier deux 3");
    expect(r.text.slice(r.at.from, r.at.to)).toBe("3");
    expect(withProposals(doc, [], "x").text).toBe(doc);
  });
});

describe("demande au moteur", () => {
  const R = "C:/p";
  beforeEach(() => {
    clearReviews();
    useStore.setState({ projects: { [R]: { root: R, name: "p", main: "main.typ", active: "ch.typ", compileMode: "main", buffers: { "ch.typ": "un deux" }, saved: { "ch.typ": "un deux" }, tree: [], compile: { pages: [{ hash: String(Math.random()) }] } } } as never });
    editors[R] = { getText: () => "un deux", proposals: () => [{ key: "a", from: 3, to: 7, insert: "DEUX" }, { key: "b", from: 0, to: 2, insert: "UN" }] } as never;
  });
  afterEach(() => { vi.restoreAllMocks(); delete editors[R]; clearReviews(); });
  it("elle seule, une fois : repasser la souris ne recompile pas", async () => {
    const f = vi.spyOn(api, "proposalView").mockResolvedValue(ok);
    expect(await proposalView(R, "ch.typ", "a", null)).toMatchObject({ page: 2, together: false });
    await proposalView(R, "ch.typ", "a", null);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]!.slice(0, 5)).toEqual([{ root: R, main: "main.typ", overlay: { "ch.typ": "un DEUX" } }, "ch.typ", 3, 7, null]);
  });
  it("seule elle ne compile pas : essayée avec les autres, d'autres fichiers compris", async () => {
    addReviews(R, [{ key: "a", file: "ch.typ", search: "deux", replace: "DEUX", count: 3 }, { key: "b", file: "ch.typ", search: "un", replace: "UN", count: 3 }, { key: "c", file: "z.typ", search: "zut", replace: "ZUT", count: 3 }]);
    vi.spyOn(api, "readText").mockResolvedValue("oh zut");
    const f = vi.spyOn(api, "proposalView").mockResolvedValueOnce(bad).mockResolvedValueOnce(ok);
    expect(await proposalView(R, "ch.typ", "a", null)).toMatchObject({ together: true, error: null });
    expect(f.mock.calls[1]![0].overlay).toEqual({ "ch.typ": "UN DEUX", "z.typ": "oh ZUT" });
  });
  it("fausse dans tous les cas : son erreur à elle ; déjà décidée : rien", async () => {
    vi.spyOn(api, "proposalView").mockResolvedValue(bad);
    expect((await proposalView(R, "ch.typ", "a", null))!.error).toBeTruthy();
    expect(await proposalView(R, "ch.typ", "partie", null)).toBeNull();
    expect(await proposalView(R, "autre.typ", "a", null)).toBeNull();
  });
});

describe("souris", () => {
  const box = { isConnected: true, getBoundingClientRect: () => ({ left: 0, right: 10, top: 0, bottom: 10 }) } as never as HTMLElement;
  const key = () => useStore.getState().proposalPeek?.key ?? null;
  beforeEach(() => { vi.useFakeTimers(); closePeek(); });
  afterEach(() => { closePeek(); vi.useRealTimers(); });
  it("passer ne montre rien ; rester montre ; partir ferme, sauf vers l'image", () => {
    peekProposal("R", "f", "a", box, false); vi.advanceTimersByTime(SHOW_MS - 50); peekProposal("R", "f", null, box, false); vi.advanceTimersByTime(1000);
    expect(key()).toBeNull();
    peekProposal("R", "f", "a", box, false); vi.advanceTimersByTime(SHOW_MS);
    expect(key()).toBe("a");
    peekProposal("R", "f", null, box, false); vi.advanceTimersByTime(HIDE_MS - 50); holdPeek(); vi.advanceTimersByTime(1000);
    expect(key()).toBe("a");
    peekProposal("R", "f", null, box, false); vi.advanceTimersByTime(HIDE_MS);
    expect(key()).toBeNull();
  });
  it("cliqué : reste, même en survolant une autre ; un second clic ferme", () => {
    peekProposal("R", "f", "a", box, true); peekProposal("R", "f", null, box, false); peekProposal("R", "f", "b", box, false); vi.advanceTimersByTime(2000);
    expect(key()).toBe("a");
    peekProposal("R", "f", "a", box, true);
    expect(key()).toBeNull();
  });
});

describe("place de l'image", () => {
  const win = { w: 1500, h: 860 };
  it("toujours entière dans la fenêtre et jamais sur le passage", () => {
    for (const box of [{ left: 80, right: 700, top: 80, bottom: 560 }, { left: 700, right: 1480, top: 300, bottom: 400 }, { left: 20, right: 1480, top: 20, bottom: 300 }, { left: 20, right: 1480, top: 600, bottom: 850 }])
      for (const page of [{ width: 960, height: 540 }, { width: 595, height: 842 }]) {
        const p = placePeek(box, page, win);
        expect(p.w / p.h).toBeCloseTo(page.width / page.height);
        expect(p.left).toBeGreaterThanOrEqual(0); expect(p.top).toBeGreaterThanOrEqual(0);
        expect(p.left + p.w).toBeLessThanOrEqual(win.w); expect(p.top + p.h + 50).toBeLessThanOrEqual(win.h);
        expect(p.left >= box.right || p.left + p.w <= box.left || p.top >= box.bottom || p.top + p.h <= box.top).toBe(true);
      }
  });
});
