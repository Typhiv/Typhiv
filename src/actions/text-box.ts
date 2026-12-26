// "Text box": tried in memory on the real page, then written at the cursor (or in place of the selected text).
import { api, type ProposalView } from "../api";
import { editors, type EditorHandle } from "../lib/bridge";
import { textBoxInsert } from "../lib/text-box";
import { getProject } from "../store";
import { compileTarget, overlayOf, previewOverlay } from "./compile";

/** Passage selected in the editor (empty: the cursor's place). */
export function selectedRange(h: EditorHandle): { from: number; to: number } {
  const at = h.offset(), sel = h.around().selected;
  const from = sel && h.getText().slice(at, at + sel.length) !== sel ? at - sel.length : at;
  return { from, to: from + sel.length };
}

function planned(h: EditorHandle, code: string) {
  const s = h.around();
  return { ...selectedRange(h), insert: textBoxInsert(code, s.before, s.after) };
}

/** The page where the box would land. `null`: no Typst file open any more. */
export async function tryTextBox(root: string, code: string): Promise<ProposalView | null> {
  const h = editors[root], p = getProject(root), file = p?.active;
  const main = p && (compileTarget(p) ?? p.main ?? file);
  if (!h || !p || !file || !main) return null;
  const e = planned(h, code), doc = h.getText();
  const overlay = { ...overlayOf(p), ...previewOverlay.get(root), [file]: doc.slice(0, e.from) + e.insert + doc.slice(e.to) };
  return api.proposalView({ root, main, overlay }, file, e.from, e.from + e.insert.length, null, 1400);
}

export function insertTextBox(root: string, code: string) {
  const h = editors[root];
  if (!h) return;
  h.edit([planned(h, code)]);
  setTimeout(() => h.focus(), 0);
}
