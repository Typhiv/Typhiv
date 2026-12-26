// AI changes awaiting review in the editor (old text in red, new in green, ✓ / ✗ in place).
// This module knows neither React nor CodeMirror: the editor reads it, the AI panel feeds it.

import { placeEdit, type EditState } from "./ai-edits";
import { REVIEW_PREFIX } from "./suggestions";

export interface Review {
  /** "discussion|message|change number" */
  key: string;
  file: string;
  search: string;
  replace: string;
  /** Number of changes in the message (to store the state of each). */
  count: number;
  /** A colleague's correction: who suggests it (and why), and its own way of finding the place. */
  by?: string;
  place?: (doc: string) => { from: number; to: number; insert: string } | "missing";
}

const byRoot = new Map<string, Review[]>();
const listeners = new Set<(root: string) => void>();
let decider: ((root: string, key: string, state: EditState) => void) | null = null;

export const reviewKey = (chatId: string, msg: number, edit: number) => `${chatId}|${msg}|${edit}`;
export function parseKey(key: string): { chatId: string; msg: number; edit: number } | null {
  const m = /^(.+)\|(\d+)\|(\d+)$/.exec(key);
  return m ? { chatId: m[1]!, msg: Number(m[2]), edit: Number(m[3]) } : null;
}

export function onReviews(f: (root: string) => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
const emit = (root: string) => listeners.forEach((f) => f(root));

/** Adds changes to review (without duplicates). */
export function addReviews(root: string, list: Review[]) {
  const cur = byRoot.get(root) ?? [];
  const fresh = list.filter((r) => !cur.some((c) => c.key === r.key));
  if (!fresh.length) return;
  byRoot.set(root, [...cur, ...fresh]);
  emit(root);
}

export function removeReview(root: string, key: string) {
  const cur = byRoot.get(root) ?? [];
  if (!cur.some((c) => c.key === key)) return;
  byRoot.set(root, cur.filter((c) => c.key !== key));
  emit(root);
}

/** Keeps only the changes for which `keep` says yes. */
export function keepReviews(root: string, keep: (key: string) => boolean) {
  const cur = byRoot.get(root) ?? [], next = cur.filter((c) => keep(c.key));
  if (next.length === cur.length) return;
  byRoot.set(root, next);
  emit(root);
}

/** Deleted discussions: their changes no longer need review (they could no longer be stored nor undone). */
export function dropReviews(root: string, chatIds: string[]) {
  const cur = byRoot.get(root) ?? [];
  const next = cur.filter((c) => !chatIds.includes(parseKey(c.key)?.chatId ?? ""));
  if (next.length === cur.length) return;
  byRoot.set(root, next);
  emit(root);
}

/** Everything awaiting a decision in this project, all files together. */
export const allReviews = (root: string) => byRoot.get(root) ?? [];
export const reviewsFor = (root: string, file: string) => (byRoot.get(root) ?? []).filter((r) => r.file === file);
export const hasReview = (root: string, key: string) => (byRoot.get(root) ?? []).some((r) => r.key === key);

let acceptGuard: ((root: string, key: string) => Promise<boolean>) | null = null;
/** The AI panel indicates here whether to ask before accepting (change that breaks the trial compilation). */
export function setAcceptGuard(f: ((root: string, key: string) => Promise<boolean>) | null) {
  acceptGuard = f;
}
/** Accept this change? (true without a question if the trial compilation passed or did not take place) */
export const mayAccept = (root: string, key: string) => (acceptGuard ? acceptGuard(root, key) : Promise.resolve(true));

/** The AI panel indicates here how to store a decision (Accept / Reject / not found). */
export function setDecider(f: (root: string, key: string, state: EditState) => void) {
  decider = f;
}

let suggestionDecider: ((root: string, key: string, state: EditState) => void) | null = null;
/** Same thing for review corrections (src/actions/suggestions.ts). */
export function setSuggestionDecider(f: (root: string, key: string, state: EditState) => void) {
  suggestionDecider = f;
}

/** Decision made (in the editor or the panel): it is stored and the change is removed from the review. */
export function decide(root: string, key: string, state: EditState) {
  removeReview(root, key);
  (key.startsWith(REVIEW_PREFIX) ? suggestionDecider : decider)?.(root, key, state);
}

/** For the tests. */
export function clearReviews() {
  byRoot.clear();
}




export interface Placed { key: string; from: number; to: number; insert: string; by?: string }

/** Where to display each change to review in `doc`. Those already displayed keep their place (they follow
 *  the typing); a change not found is reported; one that overlaps another waits until that one is decided. */
export function planProposals(doc: string, reviews: Review[], shown: Placed[]): { proposals: Placed[]; failed: { key: string; state: "missing" | "ambiguous" }[] } {
  const keys = new Set(reviews.map((r) => r.key));
  const proposals = shown.filter((p) => keys.has(p.key));
  const failed: { key: string; state: "missing" | "ambiguous" }[] = [];
  for (const r of reviews) {
    if (proposals.some((p) => p.key === r.key)) continue;
    const at = r.place ? r.place(doc) : placeEdit(doc, r);
    if (typeof at === "string") { failed.push({ key: r.key, state: at }); continue; }
    const placed: Placed = { key: r.key, ...at, ...(r.by ? { by: r.by } : {}) };
    const overlaps = proposals.some((p) => placed.from < p.to && p.from < placed.to || (placed.from === placed.to && placed.from === p.to));
    if (!overlaps) proposals.push(placed);
  }
  return { proposals, failed };
}
