// Slides with "step by step" points: whatever is written on the slide stays at every step (asked by the user on 31 Dec 2026).
// After a compilation and a pause in the typing, the text around `#pas-a-pas[…]` goes into it by itself, tried in memory first.
import { api, type CompileRequest } from "../api";
import { editors } from "../lib/bridge";
import { mergeView } from "../lib/merge-fields";
import { isReadOnly } from "../lib/readonly";
import { applyEdits, gatherSteps } from "../lib/steps";
import { getProject, toast } from "../store";

const PAUSE_MS = 1500;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Slides refused by the trial, and text before the last change of a file: put back by Ctrl+Z, it is left as the user wants it. */
const refused = new Set<string>(), before = new Map<string, string>(), stopped = new Set<string>();

export function gatherSoon(root: string, request: CompileRequest) {
  clearTimeout(timers.get(root));
  // Only a presentation in steps made with diapo.typ (touying and polylux: groups from 1,000,000).
  if (isReadOnly(root) || mergeView.has(root) || !getProject(root)?.compile.pages.some((p) => p.group != null && p.group < 1_000_000)) return;
  timers.set(root, setTimeout(() => void gather(root, request), PAUSE_MS));
}

export async function gather(root: string, request: CompileRequest) {
  const p = getProject(root), h = editors[root], file = p?.active;
  if (!p || !h || !file || !/\.typ$/i.test(file) || isReadOnly(root)) return;
  const text = h.getText(), pages = p.compile.pages.length, id = root + "\0" + file;
  if (before.get(id) === text) stopped.add(id);
  if (stopped.has(id)) return;
  const { edits } = gatherSteps(text);
  if (!edits.length) return;
  const key = id + "\0" + text.slice(edits[0]!.from, edits.at(-1)!.to);
  if (refused.has(key)) return;
  // Same number of pages, and it compiles: otherwise nothing is touched.
  const n = await api.pageImage({ ...request, overlay: { ...request.overlay, [file]: applyEdits(text, edits) } }, 1).then((r) => r[1], () => 0);
  if (n !== pages) return void refused.add(key);
  const now = getProject(root);
  if (editors[root] !== h || now?.active !== file || h.getText() !== text) return; // typing went on: the next compilation will look again
  before.set(id, text);
  h.edit(edits);
  toast("info", "Le texte autour des points est entré dans #pas-a-pas[…] : toute la diapositive reste affichée, et les points s'ajoutent. Ctrl+Z annule.");
}
