// Where a chart, a citation, an image… goes when the cursor is still in the settings at the top of the file.

/** Where the text starts: after the comments and the #set, #show, #import and #let at the top (the end of the file if there is nothing else). */
export function textStart(doc: string): number {
  let i = 0;
  while (i < doc.length) {
    const rest = doc.slice(i), skip = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(rest);
    if (skip) { i += skip[0].length; continue; }
    if (!/^#(?:set|show|import|let)\b/.test(rest)) return i;
    i = statementEnd(doc, i);
  }
  return doc.length;
}

/** End of a setting: its line, or the line where its last bracket closes. */
function statementEnd(doc: string, from: number): number {
  const open: string[] = [];
  for (let i = from; i < doc.length; i++) {
    const c = doc[i]!, inText = open.at(-1) === "[";
    if (c === "\\") i++;
    else if (c === "/" && doc[i + 1] === "/" && doc[i - 1] !== ":") { const n = doc.indexOf("\n", i); if (n < 0) return doc.length; i = n - 1; }
    else if (c === "/" && doc[i + 1] === "*") { const n = doc.indexOf("*/", i + 2); if (n < 0) return doc.length; i = n + 1; }
    else if (c === '"' && !inText) { i++; while (i < doc.length && doc[i] !== '"') i += doc[i] === "\\" ? 2 : 1; }
    else if (c === "[" || c === "{" || (c === "(" && !inText)) open.push(c);
    else if (c === "]" || c === "}" || (c === ")" && !inText)) open.pop();
    else if (c === "\n" && !open.length) return i;
  }
  return doc.length;
}

/** The cursor is between two settings, or before them: what is written there would make an almost empty first page. */
export function beforeText(doc: string, pos: number): boolean {
  let i = 0;
  const start = textStart(doc);
  if (pos >= start || !doc.slice(pos, start).trim()) return false;
  // Inside a setting (a logo in the header, for example): that is where the user wants it.
  while (i < pos) {
    const skip = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(doc.slice(i));
    const end = skip ? i + skip[0].length : statementEnd(doc, i);
    if (!skip && pos < end && /[([{]/.test(doc.slice(i, pos))) return false;
    i = end;
  }
  // Only comments left before the text: nothing would be laid out before a setting.
  return /^[ \t]*#(?:set|show|import|let)\b/m.test(doc.slice(doc.lastIndexOf("\n", pos - 1) + 1, start));
}

/** End of the text: before the lists and the bibliography that close it. `to`: end of the blank space after it. */
export function textEnd(doc: string): { from: number; to: number; closing: boolean } {
  const lists = doc.search(/^#(?:bibliography|tables-glossaire)\(/m), to = lists < 0 ? doc.length : lists;
  return { from: doc.slice(0, to).trimEnd().length, to, closing: lists >= 0 };
}
