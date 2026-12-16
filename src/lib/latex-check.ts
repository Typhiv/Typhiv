// Repère le LaTeX dans le code proposé par l'IA (beaucoup de modèles en écrivent par habitude, surtout dans les équations).
// Typst n'a pas ces commandes : \frac, \text{…}, \begin{…}… ne marchent pas. Le panneau IA prévient et propose de faire refaire.

/** Commandes LaTeX courantes (sans la barre oblique). En Typst, « \ » ne sert qu'à aller à la ligne ou à échapper un caractère. */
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

/** Commandes LaTeX trouvées dans \`code\` (« \frac », « $$ »…), sans doublon, dans l'ordre. Vide : rien de suspect. */
export function latexIn(code: string): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(/\\([A-Za-z]+)/g)) {
    const name = m[1]!;
    const next = code[m.index! + m[0].length] ?? "";
    // « \u{…} » est un caractère Unicode en Typst ; une commande inconnue suivie de « { » est presque sûrement du LaTeX.
    if (LATEX.has(name) || (next === "{" && name !== "u")) found.add("\\" + name);
  }
  if (/(^|[^\\])\$\$/.test(code)) found.add("$$");
  return [...found];
}

/**
 * LaTeX dans une réponse de l'IA : seulement là où il ferait une erreur, c.-à-d. le nouveau texte des modifications de fichiers
 * Typst, et les blocs de code Typst (ou sans langage). Un bloc ```latex (l'original montré pour comparer) ou un .bib ne comptent pas.
 */
export function latexInReply(edits: { file: string; replace: string }[], parts: ({ type: "text"; text: string } | { type: "code"; lang: string; code: string })[]): string[] {
  const code = [
    ...edits.filter((e) => /\.typ$/i.test(e.file)).map((e) => e.replace),
    ...parts.flatMap((p) => (p.type === "code" && ["", "typ", "typst", "typc"].includes(p.lang) ? [p.code] : [])),
  ];
  return latexIn(code.join("\n"));
}

/** Commandes LaTeX écrites « à la Typst » : elles n'existent pas (vu avec NVIDIA : « remplacer par #section »). */
const FAKE = /#(section|subsection|subsubsection|chapter|textbf|textit|texttt|begin|usepackage|includegraphics|newpage|clearpage|documentclass|maketitle|tableofcontents)\b/g;

/**
 * LaTeX n'importe où dans une réponse, explications comprises : l'IA croit alors que le projet est en LaTeX et ses conseils sont faux.
 * `known` : fonctions du projet (« #section » peut y être définie).
 */
export function latexAdvice(edits: { file: string; replace: string }[], parts: Parameters<typeof latexInReply>[1], known: string[] = []): string[] {
  const found = new Set(latexInReply(edits, parts));
  for (const p of parts) {
    const text = p.type === "text" ? p.text : ["", "typ", "typst", "typc"].includes(p.lang) ? p.code : "";
    // Dans une phrase, seulement ce qui est sûr : « \\text{ », ou une commande entre deux $.
    for (const m of text.matchAll(/\\([A-Za-z]+)\{/g)) if (LATEX.has(m[1]!)) found.add("\\" + m[1]);
    for (const m of text.matchAll(/\$([^$\n]{1,200})\$/g)) for (const c of latexIn(m[1]!)) found.add(c);
    for (const m of text.matchAll(FAKE)) if (!known.includes(m[1]!)) found.add("#" + m[1]);
  }
  return [...found];
}
/** L'utilisateur parle lui-même de LaTeX (convertir, comparer) : en trouver dans la réponse est alors normal. */
export const aboutLatex = (question: string) => /latex|\btex\b|overleaf|\\[A-Za-z]{2,}/i.test(question);

type Tr = (s: string, vars?: Record<string, string>) => string;
const fill: Tr = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** Demande renvoyée à l'IA pour qu'elle refasse en Typst ce qu'elle a écrit en LaTeX. */
export function latexQuestion(bits: string[], tr: Tr = fill): string {
  const list = bits.slice(0, 8).join(", ");
  return [
    tr("Ta réponse contient du LaTeX ({list}), que Typst ne comprend pas.", { list }),
    tr("Refais exactement les mêmes modifications en Typst pur, en suivant l'aide-mémoire « Maths en Typst » : un mot dans une équation entre guillemets (\"si\"), fractions avec / , sqrt(x), lettres grecques sans barre oblique (alpha), mat(…), cases(…)."),
  ].join("\n");
}
