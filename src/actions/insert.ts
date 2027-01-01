// What the "/" menu offers can also be placed in one click, from "Insert" in the "Formatting" panel.
import { t } from "../i18n";
import { editors, type EditorHandle } from "../lib/bridge";
import { looksLikeSlides } from "../lib/export-memory";
import { beforeText, textEnd } from "../lib/insert-place";
import { SLASH_ITEMS, localTpl, type SlashItem } from "../lib/slash-menu";
import { stepsEdit } from "../lib/steps";
import { getProject, toast, useStore } from "../store";
import { isReadOnly } from "../lib/readonly";
import { ensureDiapo } from "./annotations";
import { selectedRange } from "./text-box";

/** Window to open, or work to do after the insertion (`diapo.typ` added to the project). `file`: file being written. */
export const slashOpeners = (root: string, file: () => string): Partial<Record<string, () => void>> => ({
  table: () => useStore.setState({ modal: { type: "table-builder", root } }),
  linked: () => useStore.setState({ modal: { type: "linked-table", root } }),
  video: () => useStore.setState({ modal: { type: "video-picker", root } }),
  math: () => useStore.setState({ modal: { type: "math-builder", root } }),
  textbox: () => useStore.setState({ modal: { type: "text-box", root } }),
  schema: () => useStore.setState({ modal: { type: "schema-picker", root } }),
  chart: () => useStore.setState({ modal: { type: "chart-picker", root } }),
  gloss: () => useStore.setState({ modal: { type: "glossary", root } }),
  biblio: () => useStore.setState({ modal: { type: "cite-style", root } }),
  notes: () => void ensureDiapo(root, file()),
  steps: () => addStep(root, file()),
});

/** Text only of a template: fields become their name. */
const plain = (tpl: string) => tpl.replace(/\$\{([^}]*)\}/g, "$1");

/**
 * How to place a template where the cursor is. `around`: selected text kept, inside (box, note…) or before
 * (image…), never erased; `snippet`: fields to fill in. A block (slide, image…) always has its own line.
 */
export function placeItem(i: SlashItem, before: string, selected: string, after: string): { snippet: string } | { around: [string, string, string] } {
  const tpl = localTpl(i.tpl!);
  const start = i.block && before.trim() ? "\n\n" : "", end = i.block && after.trim() ? "\n\n" : "";
  if (!selected) return { snippet: start + tpl + end };
  if (!i.wraps) return { around: ["", (i.block ? "\n\n" : " ") + plain(tpl) + end, ""] };
  const at = tpl.search(/\$\{[^}]*\}/), field = /\$\{([^}]*)\}/.exec(tpl)!;
  return { around: [start + tpl.slice(0, at), plain(tpl.slice(at + field[0].length)) + end, field[1]!] };
}

/**
 * Presentation, cursor still in the settings at the start (file just opened): writing there would make a blank page
 * before the first slide. Returns where to write instead (the end), or `null` if the cursor is well placed.
 */
export function outOfSettings(doc: string, pos: number): number | null {
  const first = doc.search(/^(?:=+ |#(?:pas-a-pas|step-by-step)\[|#page\()/m), end = first < 0 ? doc.length : first;
  if (pos > end || !doc.slice(pos).trim()) return null;
  const before = doc.slice(0, pos), count = (re: RegExp) => before.match(re)?.length ?? 0;
  const inside = count(/[([{]/g) > count(/[)\]}]/g);
  return inside || /^#(?:set|show|import|let)\b/m.test(doc.slice(doc.lastIndexOf("\n", pos - 1) + 1, end)) ? doc.length : null;
}

/**
 * To call before writing at the cursor what the user picked elsewhere (chart, image, table, citation…). File just opened,
 * cursor never put in the text: it goes to the end of the text, and the user is told. A selection or a cursor in the text stays.
 */
export function settleCursor(root: string): void {
  const h = editors[root], file = getProject(root)?.active;
  if (!h || !file || !/\.typ$/i.test(file) || isReadOnly(root)) return;
  const doc = h.getText(), pos = h.offset();
  const slides = looksLikeSlides(getProject(root)!.compile.pages) && outOfSettings(doc, pos) !== null;
  if ((!slides && !beforeText(doc, pos)) || h.around().selected) return;
  const { from, to, closing } = textEnd(doc);
  if (closing || !slides) {
    h.edit([{ from, to, insert: closing ? "\n\n\n\n" : "\n\n" }]);
    h.goToOffset(from + 2);
  } else h.goToOffset(doc.length);
  toast("info", "Votre curseur était encore dans les réglages du début : c'est placé à la fin du texte.");
}

function place(i: SlashItem, h: EditorHandle) {
  const s = h.around();
  const how = placeItem(i, s.before, s.selected, s.after);
  if ("snippet" in how) h.insertTemplate(how.snippet); else h.wrap(...how.around);
}

/** "Step-by-step appearance": one more point after the others, the whole slide being repeated at each step (`stepsEdit`). */
function addStep(root: string, file: string) {
  const h = editors[root];
  if (!h) return;
  const slides = looksLikeSlides(getProject(root)?.compile.pages ?? []);
  const { from, to } = selectedRange(h);
  const r = slides ? stepsEdit(h.getText(), from, to) : null;
  if (r) {
    h.edit([{ from: r.from, to: r.to, insert: r.insert }]);
    if (r.caret !== null) { h.goToOffset(r.caret); h.insertTemplate(localTpl(r.tpl)); }
  } else {
    place(SLASH_ITEMS.find((x) => x.id === "steps")!, h);
    toast("info", slides
      ? "Toute la diapositive reste affichée, et chaque #apparait(k)[…] s'y ajoute : dans la présentation, « Suivant » montre le point d'après."
      : "L'apparition pas à pas sert aux présentations : chaque étape devient une page de plus.");
  }
  void ensureDiapo(root, file);
}

export function insertItem(root: string, id: string) {
  const i = SLASH_ITEMS.find((x) => x.id === id), h = editors[root], file = getProject(root)?.active;
  if (!i) return;
  if (!h || !file || !/\.typ$/i.test(file)) return void toast("info", "Ouvrez d'abord un fichier .typ pour mettre en forme.");
  // Windows (table, chart…) do it themselves, once something is really inserted.
  if ((i.tpl && !i.own) || id === "steps" || id === "textbox") settleCursor(root);
  if (i.tpl && !i.own) place(i, h);
  slashOpeners(root, () => file)[id]?.();
}

/** Button tooltip: what it does, and the "/" menu shortcut. */
export const itemTitle = (i: SlashItem) => `${t(i.hint ?? i.detail)} (${t("au clavier : {c}", { c: "/" + t(i.label).toLowerCase().split(/\s/)[0] })})`;
