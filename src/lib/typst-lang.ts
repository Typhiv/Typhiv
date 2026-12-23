import { StreamLanguage, syntaxHighlighting, type StringStream } from "@codemirror/language";
import { Tag, tagHighlighter, tags as t } from "@lezer/highlight";
import { codeLang, codeToken } from "./code-langs";

/**
 * Où l'on se trouve, du plus grand au plus petit : `{` et `(` = du code ; `[` = du texte à l'intérieur du code ;
 * les autres = du code commencé par un « # » dans le texte, qui finit tout seul : `let` à la fin de la ligne,
 * `flow` (if, for, while) après son dernier bloc, `ctx` (context) après son expression, `call` après l'appel.
 * Liste vide : le texte du document.
 */
type Place = "{" | "(" | "[" | "let" | "flow" | "ctx" | "call";
interface State {
  block: boolean; math: boolean; raw: boolean;
  /** Bloc de code ```langage : nombre d'accents graves qui le ferment, et son langage ("" si aucun ou inconnu). */
  fence: number; lang: string; codeComment: boolean; codeQuote: string;
  stack: Place[];
  /** Chaîne "…" commencée dans du code et pas encore fermée (elle peut faire plusieurs lignes). */
  str: boolean;
  /** La ligne finit par « = », « + »… : l'instruction continue à la ligne suivante. */
  cont: boolean;
}

const KEYWORDS = /^#(set|show|let|import|include|if|else|for|while|return|break|continue|context|in|not|and|or)(?![\w-])/;
/** Les mêmes, à l'intérieur du code, où Typst refuse le « # ». */
const CODE_WORDS = new Set("set show let import include if else for while return break continue context in not and or as".split(" "));
const VALUES = new Set(["none", "auto", "true", "false"]);
const NAME = /^[\p{L}_][\p{L}\p{N}_-]*/u;
const CODE_NUMBER = /^(?:0x[\da-fA-F]+|0b[01]+|0o[0-7]+|(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:pt|cm|mm|in|em|%|fr|deg|rad)?)(?!\w)/;

const topOf = (st: State): Place | undefined => st.stack[st.stack.length - 1];
const endsAlone = (p: Place | undefined) => p === "let" || p === "flow" || p === "ctx" || p === "call";

/** Un bloc vient d'être refermé : ce qui suit un `#if … { }` ou un `#context …` sur la même ligne est du texte. */
function afterClose(stream: StringStream, st: State, closed: string) {
  const top = topOf(st);
  if (top === "flow" && closed !== ")" && !stream.match(/^\s*(?:else\b|$)/, false)) st.stack.pop();
  else if (top === "ctx" && !stream.match(/^[.([]/, false)) st.stack.pop();
}

/** Commentaire, code entre accents graves, formule, étiquette : pareil dans le texte et dans le code. */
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

/** Un morceau de code. `undefined` : le code est fini, la suite appartient à ce qui l'entoure. */
function typstCode(stream: StringStream, st: State): string | null | undefined {
  if (stream.eatSpace()) return null;
  const c = stream.peek()!;
  if (c === ")" || c === "]" || c === "}") {
    const top = topOf(st);
    if (endsAlone(top)) return undefined;
    stream.next();
    st.cont = false;
    // Parenthèse oubliée plus haut (on est en train d'écrire) : l'accolade ou le crochet qui ferme remet d'accord.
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
  if (stream.match(KEYWORDS)) return "keyword"; // refusé par Typst ici, mais on voit au moins ce qu'on a écrit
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

/** Un morceau de texte. `inner` : texte entre crochets dans du code, où `]` rend la main au code. */
function textToken(stream: StringStream, st: State, inner: boolean): string | null {
  if (stream.sol() && stream.match(inner ? /^=+\s[^[\]#]*/ : /^=+\s.*/)) return "heading";
  if (stream.sol() && stream.match(/^\s*([-+]|\d+\.|\/)\s/)) return "meta";
  if (stream.match(/^\\[^\s\w]/)) return null; // \#, \], \$ : le signe lui-même
  if (stream.match(/^https?:\/\/[^\s\])]*/)) return null; // les « // » d'une adresse ne sont pas un commentaire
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
 * Étiquettes propres aux blocs de code ```langage : elles ont les couleurs du thème « Typst Light » de l'aperçu,
 * distinctes de celles du Typst lui-même (voir code-langs.ts et les classes tok-raw-* de index.css).
 */
const RAW_TAGS = {
  rawKeyword: Tag.define(), rawConstant: Tag.define(), rawString: Tag.define(),
  rawEscape: Tag.define(), rawComment: Tag.define(), rawFunc: Tag.define(),
};

/** Coloration syntaxique de Typst (version légère : suffisante pour lire et repérer les structures), dans le texte et dans le code. */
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
      // Langage inconnu : couleur unie jusqu'à la fin du bloc ou de la ligne.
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
      // « #let », « #set »… en début de ligne n'existe pas dans du code : une accolade manque plus haut, on repart du texte.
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
 * Couleurs par classes CSS fixes (définies dans index.css) plutôt que par styles injectés à l'exécution :
 * elles s'affichent même si la politique de sécurité de la fenêtre bloque les balises <style> dynamiques.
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
