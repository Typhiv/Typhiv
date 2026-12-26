// Ctrl+B and Ctrl+I: makes the chosen passage (or the word under the cursor) bold or italic, and removes it if it already
// is.
import { insideMath } from "./symbols";

export type Mark = "bold" | "italic";
export interface MarkEdit { changes: { from: number; to: number; insert: string }[]; anchor: number; head: number }

const SIGN: Record<Mark, string> = { bold: "*", italic: "_" };
const FUNC: Record<Mark, string> = { bold: "strong", italic: "emph" };
const MATH: Record<Mark, string> = { bold: "bold", italic: "italic" };
const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Replaces with spaces what contains * and _ that are not formatting: raw code, formulas, comments, import lines. */
function masked(text: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  return text.replace(/```[\s\S]*?(?:```|$)|`[^`]*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*|\\[\s\S]|\$[^$]*\$|^[ \t]*#(?:import|let|set|show)\b[^\n]*/gm, blank);
}

/** Passages of the paragraph [a, b[ already surrounded by the sign: positions of the two signs. */
function pairs(doc: string, a: number, b: number, sign: string): [number, number][] {
  const text = masked(doc.slice(a, b));
  const out: [number, number][] = [];
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== sign || (isWord(text[i - 1]) && isWord(text[i + 1]))) continue; // "a_b" is not italics
    if (open < 0) open = i;
    else { out.push([a + open, a + i]); open = -1; }
  }
  return out;
}

export function toggleMark(doc: string, from: number, to: number, mark: Mark): MarkEdit {
  const empty = from === to;
  const cursor = from;
  if (empty) {
    while (from > 0 && isWord(doc[from - 1])) from--;
    while (isWord(doc[to])) to++;
  } else {
    while (from < to && /\s/.test(doc[from]!)) from++;
    while (to > from && /\s/.test(doc[to - 1]!)) to--;
  }
  const caret = (shift: number, len: number, at: number): { anchor: number; head: number } => (empty ? { anchor: at, head: at } : { anchor: from + shift, head: from + shift + len });

  if (insideMath(doc.slice(0, from))) {
    const f = MATH[mark] + "(";
    if (doc.slice(from - f.length, from) === f && doc[to] === ")") {
      return { changes: [{ from: from - f.length, to: from, insert: "" }, { from: to, to: to + 1, insert: "" }], ...caret(-f.length, to - from, cursor - f.length) };
    }
    return { changes: [{ from, to: from, insert: f }, { from: to, to, insert: ")" }], ...caret(f.length, to - from, cursor + f.length) };
  }

  const sign = SIGN[mark], call = `#${FUNC[mark]}[`;
  // Already formatted with the function: "#strong[word]".
  if (doc.slice(from - call.length, from) === call && doc[to] === "]") {
    return { changes: [{ from: from - call.length, to: from, insert: "" }, { from: to, to: to + 1, insert: "" }], ...caret(-call.length, to - from, cursor - call.length) };
  }
  // Paragraph limits (empty line): Typst's formatting does not cross them.
  const before = [...doc.slice(0, from).matchAll(/\n[ \t]*\n/g)].pop();
  const start = before ? before.index! + before[0].length : 0;
  const after = /\n[ \t]*\n/.exec(doc.slice(to));
  const end = after ? to + after.index : doc.length;
  const around = pairs(doc, start, end, sign).find(([a, b]) => a <= from && b + 1 >= to && (empty ? b >= from : true) && (a < from || from < to));
  if (around) {
    const [a, b] = around;
    const shift = (p: number) => p - (p > a ? 1 : 0) - (p > b ? 1 : 0);
    return {
      changes: [{ from: a, to: a + 1, insert: "" }, { from: b, to: b + 1, insert: "" }],
      ...(empty ? { anchor: shift(cursor), head: shift(cursor) } : { anchor: shift(from), head: shift(to) }),
    };
  }
  // In the middle of a word, or over several paragraphs, Typst does not understand the signs: the function is written.
  const inner = doc.slice(from, to);
  const needsCall = (isWord(doc[from - 1]) && isWord(doc[from])) || (isWord(doc[to - 1]) && isWord(doc[to])) || /\n[ \t]*\n/.test(inner);
  const [l, r] = needsCall ? [call, "]"] : [sign, sign];
  return { changes: [{ from, to: from, insert: l }, { from: to, to, insert: r }], ...caret(l.length, to - from, cursor + l.length) };
}

export const applyMark = (doc: string, e: MarkEdit) => [...e.changes].sort((x, y) => y.from - x.from).reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), doc);
