// "Step-by-step appearance": each step is a page, and only what is INSIDE #pas-a-pas[…] is repeated from one step to the next.
// Seen on 26 Dec 2026: placed after the heading and the text, the block went alone to another page. Here, the whole slide
// goes into the block, and the new point is placed after the others. Rules without side effects, tested alone.

/** Depth of the (, [ and { before each letter; comments, code between ` and formulas skipped. */
function nesting(s: string): Uint16Array {
  const d = new Uint16Array(s.length + 1), stack: string[] = [];
  const skip = (from: number, to: number) => { for (let k = from; k <= to; k++) d[k] = stack.length; return to; };
  let i = 0;
  while (i < s.length) {
    d[i] = stack.length;
    const c = s[i]!;
    const after = (mark: string, from: number) => { const e = s.indexOf(mark, from); return e < 0 ? s.length : e + mark.length; };
    if (c === "\\") { i = skip(i, Math.min(i + 2, s.length)); continue; }
    if (c === "/" && s[i + 1] === "/" && s[i - 1] !== ":") { const e = s.indexOf("\n", i); i = skip(i, e < 0 ? s.length : e); continue; }
    if (c === "/" && s[i + 1] === "*") { i = skip(i, after("*/", i + 2)); continue; }
    if (c === "`") { const run = /^`+/.exec(s.slice(i))![0]; i = skip(i, run.length === 2 ? i + 2 : after(run, i + run.length)); continue; }
    if (c === "$") { i = skip(i, after("$", i + 1)); continue; }
    if (c === "(" || c === "[" || c === "{") stack.push(c);
    else if (c === ")" && stack.at(-1) === "(") stack.pop();
    else if (c === "}" && stack.at(-1) === "{") stack.pop();
    else if (c === "]" && stack.includes("[")) while (stack.pop() !== "[");
    i++;
  }
  d[s.length] = stack.length;
  return d;
}

export interface StepsEdit { from: number; to: number; insert: string; /** Where to place `tpl` (fields to fill in); `null`: nothing to place. */ caret: number | null; tpl: string }

/** First line of a hidden slide (deck.rs, `HIDDEN`). */
const HIDDEN = /^\/\* \[(?:diapositive cachée|hidden slide|ausgeblendete Folie)\]/;
const BLOCK = /#(?:pas-a-pas|step-by-step)\[/g;
/** Setting (its scope would change) or label (repeated, references would no longer know where to go): this text is not moved. */
const fixed = (s: string) => /^[ \t]*#(?:set|show|let|import)\b/m.test(s) || /<[\p{L}\d_:.-]+>/u.test(s);

/**
 * Adds a step to the slide where the cursor is (`from`-`to`: selected text, which becomes the step).
 * `null`: impossible without risk (not in a slide, settings or labels inside, separate page).
 */
export function stepsEdit(doc: string, from: number, to = from): StepsEdit | null {
  const d = nesting(doc);
  // Headings open a slide, unless the document breaks its pages itself.
  const heads = /#show heading[\s\S]{0,300}?pagebreak/.test(doc) || !/^#pagebreak\b/m.test(doc);
  const blocks = [...doc.matchAll(BLOCK)].filter((m) => d[m.index] === 0).map((m) => {
    const open = m.index + m[0].length;
    let close = open;
    while (close < doc.length && d[close + 1]! > 0) close++;
    return { start: m.index, open, close };
  }).filter((b) => doc[b.close] === "]");
  // Slide starts: `at` = where the previous one ends, `body` = where the content starts.
  // Commented text is not a slide; a slide hidden by the slide sorter (a comment, see deck.rs) ends the one before it.
  const comments = [...doc.matchAll(/\/\*[\s\S]*?\*\//g)].filter((m) => d[m.index] === 0).map((m) => ({ from: m.index, to: m.index + m[0].length, hidden: HIDDEN.test(m[0]) }));
  const commented = (i: number) => comments.some((c) => i >= c.from && i < c.to);
  if (comments.some((c) => c.hidden && from >= c.from && from < c.to)) return null;
  const starts = [...doc.matchAll(/^(?:= |#pagebreak\b[^\n]*|#page\()/gm)].filter((m) => d[m.index] === 0 && !commented(m.index) && (heads || m[0] !== "= ")).map((m) => {
    if (m[0] !== "#page(") return { at: m.index, body: m[0] === "= " ? m.index : m.index + m[0].length };
    let e = m.index + m[0].length;
    while (e < doc.length && (d[e]! > 0 || doc[e] === "[")) e++;
    return { at: m.index, body: e };
  });
  if (heads) for (const b of blocks) if (/^\s*= /.test(doc.slice(b.open, b.close))) starts.push({ at: b.start, body: b.start });
  for (const c of comments) if (c.hidden) starts.push({ at: c.from, body: c.to });
  starts.sort((a, b) => a.at - b.at);
  const here = starts.filter((s) => s.at <= from).at(-1);
  if (!here || (from < here.body && doc.startsWith("#page(", here.at))) return null;
  const next = starts.find((s) => s.at > from)?.at ?? doc.length;
  if (to > next) return null;
  const start = here.body + /^\s*/.exec(doc.slice(here.body, next))![0].length;
  const end = Math.max(start, start + doc.slice(start, next).trimEnd().length);
  const mine = blocks.filter((b) => b.start >= start && b.start < end);
  const b = mine.find((x) => from >= x.open && from <= x.close) ?? mine.at(-1);

  // Content to repeat: [a, z[; `head`: what was in front of the block and goes into it.
  const head = b ? doc.slice(start, b.start) : "";
  const move = !!b && !!head.trim();
  if (move && (mine.length > 1 || fixed(head))) return null;
  if (!b && fixed(doc.slice(start, end))) return null;
  const [a, z] = b ? [b.open, b.close] : [start, end];
  const body = doc.slice(a, z), level = b ? 1 : 0;
  const k = Math.max(1, ...[...body.matchAll(/#(?:apparait|appear)\((\d+)\)/g)].map((m) => Number(m[1]))) + 1;
  const wrap = (inner: string, caret: number | null, tpl: string): StepsEdit => {
    const before = b ? (move ? "#pas-a-pas[\n" + head.trimEnd() + "\n" : doc.slice(b.start, b.open)) : "#pas-a-pas[\n";
    return { from: b ? (move ? start : b.start) : start, to: b ? b.close + 1 : end, insert: before + inner + (b ? "]" : "\n]"), caret: caret === null ? null : (b ? (move ? start : b.start) : start) + before.length + caret, tpl };
  };

  // Selected text: it is the one that appears.
  if (to > from) {
    if (from < a || to > z || d[from] !== d[to] || d.slice(from, to).some((x) => x < d[from]!)) return null;
    const sel = doc.slice(from, to);
    if (/^\s*= /m.test(sel)) return null;
    return wrap(body.slice(0, from - a) + `#apparait(${k})[${sel}]` + body.slice(to - a), null, "");
  }

  // After the cursor's line (never in the middle of a grid), otherwise at the end.
  const indent = /^\s*?\n?([ \t]*)\S/.exec(body)?.[1] ?? (b ? "  " : "");
  const last = a + body.trimEnd().length;
  let at = last;
  if (from >= a && from < last && !/^\s*= /.test(doc.slice(doc.lastIndexOf("\n", from - 1) + 1, last))) {
    for (let e = doc.indexOf("\n", from); e >= 0 && e < last; e = doc.indexOf("\n", e + 1)) if (d[e] === level) { at = e; break; }
  }
  const line = doc.slice(Math.max(a, doc.lastIndexOf("\n", at - 1) + 1), at);
  const blank = !line.trim() && at > a;
  const left = body.slice(0, at - a - (blank ? line.length : 0)) + (blank ? "" : "\n") + indent;
  // Only a heading (or nothing): a first point is needed too, shown at once.
  const empty = !(head + body).replace(/^\s*=+ [^\n]*/gm, "").replace(/#(?:notes|speaker-notes)\[[^\]]*\]/g, "").trim();
  const right = body.slice(at - a);
  return wrap(left + (b && !right.trim() && !right.includes("\n") ? "\n" : right), left.length, empty ? "- ${Premier point}\n#apparait(2)[- ${Deuxième point}]" : `#apparait(${k})[- \${Point suivant}]`);
}
