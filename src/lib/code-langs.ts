// Code highlighting inside ```language … ``` blocks of a Typst document (C, Python, Java…).
// Light version, without dependencies, with THE SAME COLOURS as the preview: those of the "Typst Light" theme
// (typst-library, src/text/raw.rs) — red for keywords, basic types and operators, blue for functions
// and library types, green for strings, raspberry for numbers, grey for comments.
// An unknown language keeps the plain colour of code blocks.
import type { StringStream } from "@codemirror/language";

export interface CodeLang {
  keywords: Set<string>;
  /** Basic types (`int`, `void`…): in red, like keywords (storage.type). */
  types: Set<string>;
  /** Library types (`uint8_t`, `str`…): in blue, like functions (support.type). */
  support?: Set<string>;
  /** true, false, null…: in red, like keywords (constant.language). */
  atoms: Set<string>;
  line: string[];
  block?: [string, string];
  /** `#include`, `#define`… at the start of a line (C family). */
  preprocessor?: boolean;
  /** Single quotes = a single character ('a'), not a string (Rust: avoids breaking on 'a lifetimes). */
  charQuote?: boolean;
  /** Keywords in capitals or lower case indifferently (SQL). */
  caseless?: boolean;
  /** A name starting with a capital is a library type, in blue (Java, Rust, Swift…). */
  capitalTypes?: boolean;
}

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

const C_TYPES = "void char short int long float double signed unsigned bool _Bool";
const C_SUPPORT = "size_t ssize_t ptrdiff_t intptr_t uintptr_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t FILE";
const C_KW = "auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while";
const C_ATOMS = "NULL true false";

const c: CodeLang = { keywords: words(C_KW), types: words(C_TYPES), support: words(C_SUPPORT), atoms: words(C_ATOMS), line: ["//"], block: ["/*", "*/"], preprocessor: true };
const cpp: CodeLang = {
  ...c,
  keywords: words(`${C_KW} class namespace template typename public private protected virtual override final new delete this throw try catch using operator friend constexpr noexcept explicit mutable static_cast dynamic_cast reinterpret_cast const_cast nullptr auto`),
  support: words(`${C_SUPPORT} string vector map set std`),
  atoms: words("NULL nullptr true false"),
};
const csharp: CodeLang = {
  keywords: words("abstract as base break case catch class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof static struct switch this throw try typeof unchecked unsafe using var virtual volatile while async await get set"),
  types: words("bool byte char decimal double float int long object sbyte short string uint ulong ushort void"),
  atoms: words("true false null"), line: ["//"], block: ["/*", "*/"], preprocessor: true, capitalTypes: true,
};
const java: CodeLang = {
  keywords: words("abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while var record"),
  types: words("boolean byte char double float int long short void"),
  atoms: words("true false null"), line: ["//"], block: ["/*", "*/"], capitalTypes: true,
};
const js: CodeLang = {
  keywords: words("async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield"),
  types: words(""), atoms: words("true false null undefined NaN Infinity"), line: ["//"], block: ["/*", "*/"],
};
const ts: CodeLang = {
  ...js,
  keywords: words([...js.keywords].join(" ") + " interface type enum implements private public protected readonly declare namespace abstract as keyof"),
  types: words("string number boolean any unknown never void object bigint symbol"), capitalTypes: true,
};
const rust: CodeLang = {
  keywords: words("as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while"),
  types: words("i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str"),
  atoms: words("true false None Some Ok Err"), line: ["//"], block: ["/*", "*/"], charQuote: true, capitalTypes: true,
};
const go: CodeLang = {
  keywords: words("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var"),
  types: words("bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr"),
  atoms: words("true false nil iota"), line: ["//"], block: ["/*", "*/"],
};
const python: CodeLang = {
  keywords: words("and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case"),
  types: words(""), support: words("int float str bool list dict set tuple bytes object complex print len range open"),
  atoms: words("True False None self"), line: ["#"],
};
const shell: CodeLang = {
  keywords: words("if then else elif fi for while until do done case esac in function return local export source echo cd exit set unset read shift"),
  types: words(""), atoms: words("true false"), line: ["#"],
};
const sql: CodeLang = {
  keywords: words("select from where insert into values update set delete create table drop alter add primary key foreign references join inner left right outer full on group by order having limit offset as and or not null is in like between distinct union all exists case when then else end index view default unique asc desc"),
  types: words("int integer bigint smallint varchar char text date datetime timestamp boolean float double decimal numeric serial"),
  atoms: words("true false"), line: ["--"], block: ["/*", "*/"], caseless: true,
};
const json: CodeLang = { keywords: words(""), types: words(""), atoms: words("true false null"), line: [] };
const kotlin: CodeLang = {
  keywords: words("as break class continue do else for fun if in interface is object package return super this throw try typealias val var when while import private public protected internal override open abstract data sealed companion suspend"),
  types: words(""),
  atoms: words("true false null"), line: ["//"], block: ["/*", "*/"], capitalTypes: true,
};
const swift: CodeLang = {
  keywords: words("class deinit enum extension func import init let protocol struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch is rethrows throw throws try public private internal fileprivate static override mutating self Self"),
  types: words(""),
  atoms: words("true false nil"), line: ["//"], block: ["/*", "*/"], capitalTypes: true,
};
const php: CodeLang = {
  keywords: words("abstract and as break case catch class const continue default do echo else elseif extends final finally for foreach function global if implements interface namespace new or private protected public require return static switch throw try use var while"),
  types: words("int float string bool array object void"), atoms: words("true false null TRUE FALSE NULL"),
  line: ["//", "#"], block: ["/*", "*/"],
};

const LANGS: Record<string, CodeLang> = {
  c, h: c, cpp, "c++": cpp, cc: cpp, cxx: cpp, hpp: cpp, arduino: cpp, ino: cpp,
  cs: csharp, csharp, "c#": csharp, java, js, javascript: js, jsx: js, mjs: js,
  ts, typescript: ts, tsx: ts, rust, rs: rust, go, golang: go, python, py: python,
  sh: shell, bash: shell, shell, zsh: shell, console: shell, sql, json, kotlin, kt: kotlin, swift, php,
};

/** Description of a code block's language (`C`, `py`, `rust`…), or `null` if it is not known. */
export function codeLang(tag: string): CodeLang | null {
  return LANGS[tag.toLowerCase()] ?? null;
}

/** Highlighting state in a code block (comment over several lines, string cut by a \n). */
export interface CodeState { codeComment: boolean; codeQuote: string }

/**
 * Names of the tokens of a code block (one per colour of the "Typst Light" theme); typst-lang.ts links them to
 * their tags and index.css to their colours.
 */
export type CodeTokenName = "rawKeyword" | "rawConstant" | "rawString" | "rawEscape" | "rawComment" | "rawFunc";

/** Moves on until the end of the line or the end of the block (`fence`). */
function eatUntil(stream: StringStream, fence: string, stop?: string): boolean {
  while (!stream.eol()) {
    if (stop && stream.match(stop)) return true;
    if (stream.match(fence, false)) return false;
    stream.next();
  }
  return false;
}

/** Rest of a string: text up to the next \ or the closing quote (included). */
function stringPart(stream: StringStream, st: CodeState, fence: string): CodeTokenName {
  if (stream.match(/^\\./)) return "rawEscape";
  while (!stream.eol()) {
    if (stream.match(fence, false) || stream.peek() === "\\") return "rawString";
    if (stream.next() === st.codeQuote) { st.codeQuote = ""; return "rawString"; }
  }
  st.codeQuote = ""; // a string does not continue on the next line
  return "rawString";
}

const OPERATOR = /^(?:[=+\-*/%&|^~!<>?]+|:(?!:))/;

/**
 * Reads a code token (the block does not close here: the caller checks the ``` end first).
 * Returns the token's name, or null for a text without colour (names, punctuation).
 */
export function codeToken(stream: StringStream, st: CodeState, lang: CodeLang, fence: string): CodeTokenName | null {
  if (stream.sol()) st.codeQuote = "";
  if (st.codeComment && lang.block) {
    if (eatUntil(stream, fence, lang.block[1])) st.codeComment = false;
    return "rawComment";
  }
  if (st.codeQuote) return stringPart(stream, st, fence);
  if (stream.eatSpace()) return null;
  for (const l of lang.line) {
    if (stream.match(l)) { eatUntil(stream, fence); return "rawComment"; }
  }
  if (lang.block && stream.match(lang.block[0])) {
    st.codeComment = !eatUntil(stream, fence, lang.block[1]);
    return "rawComment";
  }
  const before = stream.string.slice(0, stream.start);
  if (lang.preprocessor) {
    if (/^\s*$/.test(before) && stream.match(/^#\s*[A-Za-z]+/)) return "rawKeyword";
    // #include <stdio.h>: the file name is a string; #define NAME: the name is in blue
    if (/^\s*#\s*include\s*$/.test(before) && stream.match(/^<[^>\n]*>/)) return "rawString";
    if (/^\s*#\s*define\s+$/.test(before) && stream.match(/^[A-Za-z_]\w*/)) return "rawFunc";
  }
  const q = stream.peek();
  if (q === "'" && lang.charQuote) {
    if (stream.match(/^'(?:\\.|[^\\'\n])'/)) return "rawString";
  } else if (q === '"' || q === "'") {
    stream.next();
    st.codeQuote = q;
    return stringPart(stream, st, fence);
  }
  if (stream.match(/^(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)[A-Za-z]*/)) return "rawConstant";
  const word = stream.match(/^[A-Za-z_$][\w$]*/) as RegExpMatchArray | null;
  if (word) {
    const w = word[0];
    const key = lang.caseless ? w.toLowerCase() : w;
    if (lang.keywords.has(key) || lang.types.has(key) || lang.atoms.has(w)) return "rawKeyword";
    if (lang.support?.has(key)) return "rawFunc";
    if (/^\s*\(/.test(stream.string.slice(stream.pos)) || (lang.charQuote && stream.peek() === "!")) return "rawFunc";
    if (lang.capitalTypes && /^[A-Z][a-z]/.test(w)) return "rawFunc";
    return null;
  }
  // Operators (= == << |= & …) in red, as in the preview; `->`, `::` and `.` stay without colour.
  if (stream.match("->") || stream.match("::")) return null;
  if (stream.match(OPERATOR)) return "rawKeyword";
  stream.next();
  return null;
}
