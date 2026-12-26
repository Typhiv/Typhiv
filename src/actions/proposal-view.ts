// Rendering of a suggested change (AI or colleague) before accepting it: hover the green passage, or "👁 See the result".
import { api, type ProposalView } from "../api";
import { allReviews, planProposals, type Placed } from "../lib/ai-review";
import { editors } from "../lib/bridge";
import { toLf } from "../lib/eol";
import { getProject, useStore } from "../store";
import { compileTarget, overlayOf, previewOverlay } from "./compile";

/** Delay before showing (the mouse may just be passing by), and before closing (it is heading for the image). */
export const SHOW_MS = 350, HIDE_MS = 250;
let timer: ReturnType<typeof setTimeout> | undefined;

export function peekProposal(root: string, file: string, key: string | null, box: HTMLElement, pinned: boolean) {
  clearTimeout(timer);
  const cur = useStore.getState().proposalPeek;
  if (key === null) {
    if (cur && !cur.pinned) timer = setTimeout(closePeek, HIDE_MS);
    return;
  }
  const show = () => {
    if (!box.isConnected) return;
    const r = box.getBoundingClientRect();
    useStore.setState({ proposalPeek: { root, file, key, box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, pinned } });
  };
  if (pinned) return cur?.key === key && cur.pinned ? closePeek() : show();
  if (cur?.pinned || cur?.key === key) return;
  timer = setTimeout(show, SHOW_MS);
}
/** The mouse reached the image: it stays. */
export const holdPeek = () => clearTimeout(timer);
export function closePeek() {
  clearTimeout(timer);
  useStore.setState({ proposalPeek: null });
}

/** Applies changes (that do not overlap); `at`: where that of `key` ends up. */
export function withProposals(doc: string, list: Placed[], key: string): { text: string; at: { from: number; to: number } } {
  let text = "", last = 0, at = { from: 0, to: 0 };
  for (const p of [...list].sort((a, b) => a.from - b.from || a.to - b.to)) {
    text += doc.slice(last, p.from);
    if (p.key === key) at = { from: text.length, to: text.length + p.insert.length };
    text += p.insert;
    last = p.to;
  }
  return { text: text + doc.slice(last), at };
}

/** `together`: it only compiles with the other pending suggestions (a table and its reference). */
export type Shown = ProposalView & { together: boolean };

/** The latest renderings: moving the mouse back to the same place does not recompile. */
const kept = new Map<string, Promise<ProposalView>>();
const KEPT = 12;

/** `null`: it is no longer there (accepted, rejected, file moved to another tab). */
export async function proposalView(root: string, file: string, key: string, page: number | null): Promise<Shown | null> {
  const h = editors[root], p = getProject(root);
  const main = p && (compileTarget(p) ?? p.main ?? file);
  const placed = h?.proposals() ?? [], mine = placed.find((x) => x.key === key);
  if (!h || !p || !main || !mine || p.active !== file) return null;
  const doc = toLf(h.getText());
  const base = { ...overlayOf(p), ...previewOverlay.get(root) };
  const run = (list: Placed[], others: Record<string, string>) => {
    const { text, at } = withProposals(doc, list, key);
    const overlay = { ...base, ...others, [file]: text };
    // The compilation number matters: `changed` compares with the preview of the moment.
    const id = JSON.stringify([root, main, page, at, p.compile.pages.map((x) => x.hash).join(), overlay]);
    let r = kept.get(id);
    if (!r) {
      r = api.proposalView({ root, main, overlay }, file, at.from, at.to, page, 1600);
      kept.set(id, r);
      r.catch(() => kept.delete(id));
      for (const k of kept.keys()) { if (kept.size <= KEPT) break; kept.delete(k); }
    }
    return r;
  };
  const alone = await run([mine], {});
  if (!alone.error || allReviews(root).length < 2) return { ...alone, together: false };
  const others: Record<string, string> = {};
  for (const f of new Set(allReviews(root).map((r) => r.file).filter((f) => f !== file))) {
    const cur = p.buffers[f] ?? (await api.readText(root, f).catch(() => null));
    if (cur === null) continue;
    const plan = planProposals(toLf(cur), allReviews(root).filter((r) => r.file === f), []).proposals;
    others[f] = withProposals(toLf(cur), plan, "").text;
  }
  const all = await run(placed, others);
  return all.error ? { ...alone, together: false } : { ...all, together: true };
}
