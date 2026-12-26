// Spots LaTeX in the code suggested by the AI (many models write it out of habit, especially in equations).
// Typst does not have these commands: \frac, \text{…}, \begin{…}… do not work. The AI panel warns and offers to have it redone.

/** Common LaTeX commands (without the backslash). In Typst, "\" is only used to break a line or escape a character. */
const LATEX = new Set([
  "frac", "dfrac", "tfrac", "text", "textbf", "textit", "texttt", "mathrm", "mathbf", "mathit", "mathbb", "mathcal", "mathsf", "operatorname",
  "begin", "end", "left", "right", "big", "Big", "cdot", "cdots", "ldots", "dots", "times", "div", "pm", "mp",
  "leq", "geq", "neq", "le", "ge", "ne", "approx", "equiv", "sim", "propto", "infty", "partial", "nabla",
  "sum", "prod", "int", "iint", "oint", "lim", "sqrt", "to", "mapsto", "rightarrow", "leftarrow", "Rightarrow", "Leftarrow", "Leftrightarrow",
  "in", "notin", "subset", "subseteq", "cup", "cap", "forall", "exists", "hat", "bar", "vec", "overline", "underline", "tilde",
  "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", "vartheta", "iota", "kappa", "lambda", "mu", "nu",
  "xi", "pi", "rho", "sigma", "tau", "upsilon", "phi", "varphi", "chi", "psi", "omega",
  "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Phi", "Psi", "Omega",
  "section", "subsection", "subsubsection", "chapter", "emph", "cite", "ref", "eqref", "label", "item", "usepackage", "documentclass",
  "includegraphics", "caption", "hline", "quad", "qquad", "newline", "textwidth", "centering", "footnote", "url", "href",
]);

/** LaTeX commands found in \`code\` ("\frac", "$$"…), without duplicates, in order. Empty: nothing suspicious. */
export function latexIn(code: string): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(/\\([A-Za-z]+)/g)) {
    const name = m[1]!;
    const next = code[m.index! + m[0].length] ?? "";
    // "\u{…}" is a Unicode character in Typst; an unknown command followed by "{" is almost certainly LaTeX.
    if (LATEX.has(name) || (next === "{" && name !== "u")) found.add("\\" + name);
  }
  if (/(^|[^\\])\$\$/.test(code)) found.add("$$");
  return [...found];
}

/**
 * LaTeX in an AI answer: only where it would cause an error, i.e. the new text of changes to Typst
 * files, and Typst code blocks (or without a language). A ```latex block (the original shown for comparison) or a .bib do not count.
 */
export function latexInReply(edits: { file: string; replace: string }[], parts: ({ type: "text"; text: string } | { type: "code"; lang: string; code: string })[]): string[] {
  const code = [
    ...edits.filter((e) => /\.typ$/i.test(e.file)).map((e) => e.replace),
    ...parts.flatMap((p) => (p.type === "code" && ["", "typ", "typst", "typc"].includes(p.lang) ? [p.code] : [])),
  ];
  return latexIn(code.join("\n"));
}

/** LaTeX commands written "the Typst way": they do not exist (seen with NVIDIA: "replace with #section"). */
const FAKE = /#(section|subsection|subsubsection|chapter|textbf|textit|texttt|begin|usepackage|includegraphics|newpage|clearpage|documentclass|maketitle|tableofcontents)\b/g;

/**
 * LaTeX anywhere in an answer, explanations included: the AI then believes the project is in LaTeX and its advice is wrong.
 * `known`: functions of the project ("#section" may be defined there).
 */
export function latexAdvice(edits: { file: string; replace: string }[], parts: Parameters<typeof latexInReply>[1], known: string[] = []): string[] {
  const found = new Set(latexInReply(edits, parts));
  for (const p of parts) {
    const text = p.type === "text" ? p.text : ["", "typ", "typst", "typc"].includes(p.lang) ? p.code : "";
    // In a sentence, only what is certain: "\\text{", or a command between two $.
    for (const m of text.matchAll(/\\([A-Za-z]+)\{/g)) if (LATEX.has(m[1]!)) found.add("\\" + m[1]);
    for (const m of text.matchAll(/\$([^$\n]{1,200})\$/g)) for (const c of latexIn(m[1]!)) found.add(c);
    for (const m of text.matchAll(FAKE)) if (!known.includes(m[1]!)) found.add("#" + m[1]);
  }
  return [...found];
}
/** The user mentions LaTeX themselves (convert, compare): finding some in the answer is then normal. */
export const aboutLatex = (question: string) => /latex|\btex\b|overleaf|\\[A-Za-z]{2,}/i.test(question);

type Tr = (s: string, vars?: Record<string, string>) => string;
const fill: Tr = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** Request sent back to the AI so that it redoes in Typst what it wrote in LaTeX. */
export function latexQuestion(bits: string[], tr: Tr = fill): string {
  const list = bits.slice(0, 8).join(", ");
  return [
    tr("Ta réponse contient du LaTeX ({list}), que Typst ne comprend pas.", { list }),
    tr("Refais exactement les mêmes modifications en Typst pur, en suivant l'aide-mémoire « Maths en Typst » : un mot dans une équation entre guillemets (\"si\"), fractions avec / , sqrt(x), lettres grecques sans barre oblique (alpha), mat(…), cases(…)."),
  ].join("\n");
}
