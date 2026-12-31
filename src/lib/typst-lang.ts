// Colours of Typst code in the editor (light reader, not Typst's own parser).
import { StreamLanguage, syntaxHighlighting, type StringStream } from "@codemirror/language";
import { Tag, tagHighlighter, tags as t } from "@lezer/highlight";
import { codeLang, codeToken } from "./code-langs";

/**
 * Where we are, from the largest to the smallest: `{` and `(` = code; `[` = text inside code;
 * the others = code started by a "#" in the text, which ends on its own: `let` at the end of the line,
 * `flow` (if, for, while) after its last block, `ctx` (context) after its expression, `call` after the call.
 * Empty list: the text of the document.
 */
type Place = "{" | "(" | "[" | "let" | "flow" | "ctx" | "call";
interface State {
  block: boolean; math: boolean; raw: boolean;
  /** ```language code block: number of backticks that close it, and its language ("" if none or unknown). */
  fence: number; lang: string; codeComment: boolean; codeQuote: string;
  stack: Place[];
  /** "…" string started in code and not closed yet (it may span several lines). */
  str: boolean;
  /** The line ends with "=", "+"…: the statement continues on the next line. */
  cont: boolean;
}

const KEYWORDS = /^#(set|show|let|import|include|if|else|for|while|return|break|continue|context|in|not|and|or)(?![\w-])/;
/** The same, inside code, where Typst refuses the "#". */
const CODE_WORDS = new Set("set show let import include if else for while return break continue context in not and or as".split(" "));
const VALUES = new Set(["none", "auto", "true", "false"]);
const NAME = /^[\p{L}_][\p{L}\p{N}_-]*/u;
const CODE_NUMBER = /^(?:0x[\da-fA-F]+|0b[01]+|0o[0-7]+|(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:pt|cm|mm|in|em|%|fr|deg|rad)?)(?!\w)/;

const topOf = (st: State): Place | undefined => st.stack[st.stack.length - 1];
const endsAlone = (p: Place | undefined) => p === "let" || p === "flow" || p === "ctx" || p === "call";

/** A block has just been closed: what follows an `#if … { }` or a `#context …` on the same line is text. */
function afterClose(stream: StringStream, st: State, closed: string) {
  const top = topOf(st);
  if (top === "flow" && closed !== ")" && !stream.match(/^\s*(?:else\b|$)/, false)) st.stack.pop();
  else if (top === "ctx" && !stream.match(/^[.([]/, false)) st.stack.pop();
}

/** Comment, code between backticks, formula, label: the same in text and in code. */
function shared(stream: StringStream, st: State): string | undefined {
  if (stream.match("//")) { stream.skipToEnd(); return "comment"; }
  if (stream.match("/*")) { st.block = true; return "comment"; }
  const open = stream.match(/^(`{3,})([A-Za-z][\w+#-]*)?/) as RegExpMatchArray | null;
  if (open) {
    st.raw = true; st.fence = open[1].length; st.lang = open[2] ?? ""; st.codeComment = false; st.codeQuote = "";
    return "monospace";
  }
  if (stream.match(/^`[^`\n]*`/)) return "monospace";
  if (stream.peek() === "$") { stream.next(); st.math = true; return "math"; }
  return undefined;
}

/** A piece of code. `undefined`: the code is finished, what follows belongs to what surrounds it. */
function typstCode(stream: StringStream, st: State): string | null | undefined {
  if (stream.eatSpace()) return null;
  const c = stream.peek()!;
  if (c === ")" || c === "]" || c === "}") {
    const top = topOf(st);
    if (endsAlone(top)) return undefined;
    stream.next();
    st.cont = false;
    // Bracket forgotten higher up (one is writing): the closing brace or square bracket puts things right.
    const at = c === ")" ? (top === "(" ? st.stack.length - 1 : -1) : st.stack.lastIndexOf(c === "]" ? "[" : "{");
    if (at >= 0) { st.stack.length = at; afterClose(stream, st, c); }
    return null;
  }
  const same = shared(stream, st);
  if (same === "comment") return same;
  st.cont = false;
  if (same) return same;
  if (c === ";") { stream.next(); if (endsAlone(topOf(st))) st.stack.pop(); return null; }
  if (c === "(" || c === "[" || c === "{") { stream.next(); st.stack.push(c); return null; }
  if (c === '"') { stream.next(); st.str = true; return codeString(stream, st); }
  if (stream.match(/^<[\w:.-]+>/) || stream.match(/^@[\w:.-]+/)) return "labelName";
  if (stream.match(CODE_NUMBER)) return "number";
  if (stream.match(KEYWORDS)) return "keyword"; // refused by Typst here, but at least one sees what one wrote
  const field = stream.string[stream.pos - 1] === "." && stream.string[stream.pos - 2] !== ".";
  const name = stream.match(NAME) as RegExpMatchArray | null;
  if (name) {
    if (!field && CODE_WORDS.has(name[0])) { st.cont = /^(?:in|not|and|or)$/.test(name[0]); return "keyword"; }
    if (!field && VALUES.has(name[0])) return "number";
    return stream.match(/^[([]/, false) ? "func" : null;
  }
  if (stream.match("=>")) { st.cont = true; return null; }
  stream.next();
  st.cont = c === "=" || c === "+";
  return null;
}

function codeString(stream: StringStream, st: State): string {
  while (!stream.eol()) {
    const c = stream.next();
    if (c === "\\") stream.next();
    else if (c === '"') { st.str = false; break; }
  }
  return "string";
}

/** A piece of text. `inner`: text between brackets within code, where `]` gives control back to the code. */
function textToken(stream: StringStream, st: State, inner: boolean): string | null {
  if (stream.sol() && stream.match(inner ? /^=+\s[^[\]#]*/ : /^=+\s.*/)) return "heading";
  if (stream.sol() && stream.match(/^\s*([-+]|\d+\.|\/)\s/)) return "meta";
  if (stream.match(/^\\[^\s\w]/)) return null; // \#, \], \$: the character itself
  if (stream.match(/^https?:\/\/[^\s\])]*/)) return null; // the "//" of an address is not a comment
  if (inner && stream.peek() === "[") { stream.next(); st.stack.push("["); return null; }
  if (inner && stream.peek() === "]") { stream.next(); st.stack.pop(); afterClose(stream, st, "]"); return null; }
  const same = shared(stream, st);
  if (same) return same;
  if (stream.match(inner ? /^"[^"\\[\]#]*"/ : /^"(?:[^"\\]|\\.)*"?/)) return "string";
  const word = stream.match(KEYWORDS) as RegExpMatchArray | null;
  if (word) {
    if (/^(?:if|for|while)$/.test(word[1]!)) st.stack.push("flow");
    else if (word[1] === "context") st.stack.push("ctx");
    else if (!/^(?:else|in|not|and|or)$/.test(word[1]!)) st.stack.push("let");
    st.cont = false;
    return "keyword";
  }
  if (stream.match(/^#[\p{L}_][\p{L}\p{N}_-]*/u)) {
    if (stream.match(/^(?:[([]|\.[\p{L}_])/u, false)) st.stack.push("call");
    return "func";
  }
  if (stream.match(/^#[([{]/)) {
    const c = stream.string[stream.pos - 1] as "(" | "[" | "{";
    if (c === "(") st.stack.push("call");
    st.stack.push(c);
    return null;
  }
  if (stream.match(/^@[\w:.-]+/) || stream.match(/^<[\w:.-]+>/)) return "labelName";
  const prev = stream.start > 0 ? stream.string[stream.start - 1]! : " ";
  if (!/\w/.test(prev)) {
    if (stream.match(inner ? /^\*[^*\n[\]]+\*/ : /^\*[^*\n]+\*/)) return "strong";
    if (stream.match(inner ? /^_[^_\n[\]]+_/ : /^_[^_\n]+_/)) return "emphasis";
    if (stream.match(/^\d+(\.\d+)?(pt|cm|mm|in|em|%|fr|deg)?(?![\w])/)) return "number";
  }
  stream.next();
  return null;
}


/**
 * Tags specific to ```language code blocks: they have the colours of the preview's "Typst Light" theme,
 * distinct from those of Typst itself (see code-langs.ts and the tok-raw-* classes of index.css).
 */
const RAW_TAGS = {
  rawKeyword: Tag.define(), rawConstant: Tag.define(), rawString: Tag.define(),
  rawEscape: Tag.define(), rawComment: Tag.define(), rawFunc: Tag.define(),
};

/** Typst syntax highlighting (light version: enough to read and spot structures), in text and in code. */
export const typstLanguage = StreamLanguage.define<State>({
  name: "typst",
  startState: () => ({ block: false, math: false, raw: false, fence: 3, lang: "", codeComment: false, codeQuote: "", stack: [], str: false, cont: false }),
  token(stream, st) {
    if (st.block) {
      while (!stream.eol()) {
        if (stream.match("*/")) { st.block = false; break; }
        stream.next();
      }
      return "comment";
    }
    if (st.raw) {
      const fence = "`".repeat(st.fence);
      if (stream.match(fence)) { st.raw = false; st.codeComment = false; st.codeQuote = ""; return "monospace"; }
      const lang = st.lang ? codeLang(st.lang) : null;
      if (lang) return codeToken(stream, st, lang, fence);
      // Unknown language: plain colour until the end of the block or line.
      while (!stream.eol() && !stream.match(fence, false)) stream.next();
      return "monospace";
    }
    if (st.math) {
      if (stream.peek() === "$") { stream.next(); st.math = false; return "math"; }
      stream.eatWhile(/[^$]/);
      return "math";
    }
    if (st.str) return codeString(stream, st);
    if (stream.sol() && st.stack.length) {
      // "#let", "#set"… at the start of a line does not exist in code: a brace is missing higher up, we start again from
      // text.
      if (topOf(st) !== "[" && stream.match(/^#(?:let|set|show|import|include)(?![\w-])/, false)) st.stack = [];
      const top = topOf(st);
      const goesOn = top !== "call" && (st.cont || (top === "flow" && stream.match(/^\s*else\b/, false)) || (top === "let" && stream.match(/^\s*\.[A-Za-z_]/, false)));
      if (endsAlone(top) && !goesOn) st.stack.pop();
    }
    for (;;) {
      const top = topOf(st);
      if (top === undefined || top === "[") return textToken(stream, st, top === "[");
      if (top === "call") {
        const c = stream.peek();
        if (c === "(" || c === "[") { stream.next(); st.stack.push(c); return null; }
        if (stream.match(/^\.[\p{L}_][\p{L}\p{N}_-]*/u)) return stream.match(/^[([]/, false) ? "func" : null;
      } else {
        const token = typstCode(stream, st);
        if (token !== undefined) return token;
      }
      st.stack.pop();
    }
  },
  languageData: {
    commentTokens: { line: "//", block: { open: "/*", close: "*/" } },
    closeBrackets: { brackets: ["(", "[", "{", '"', "$", "`"] },
  },
  tokenTable: { math: t.special(t.string), func: t.function(t.variableName), ...RAW_TAGS },
});

/**
 * Colours through fixed CSS classes (defined in index.css) rather than styles injected at run time:
 * they are displayed even if the window's security policy blocks dynamic <style> tags.
 */
export const TOKEN_CLASSES: [unknown, string][] = [
  [t.heading, "tok-heading"], [t.comment, "tok-comment"], [t.keyword, "tok-keyword"],
  [t.function(t.variableName), "tok-func"], [t.special(t.string), "tok-math"], [t.string, "tok-string"],
  [t.labelName, "tok-label"], [t.number, "tok-number"], [t.strong, "tok-strong"], [t.emphasis, "tok-emphasis"],
  [t.monospace, "tok-mono"], [t.meta, "tok-meta"],
  [RAW_TAGS.rawKeyword, "tok-raw-kw"], [RAW_TAGS.rawConstant, "tok-raw-const"], [RAW_TAGS.rawString, "tok-raw-str"],
  [RAW_TAGS.rawEscape, "tok-raw-esc"], [RAW_TAGS.rawComment, "tok-raw-com"], [RAW_TAGS.rawFunc, "tok-raw-fn"],
];
export const typstHighlight = syntaxHighlighting(
  tagHighlighter(TOKEN_CLASSES.map(([tag, class_]) => ({ tag: tag as never, class: class_ }))),
);
