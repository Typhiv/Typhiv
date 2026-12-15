// Traduit une formule LaTeX en formule Typst, hors ligne et sans IA. Une commande inconnue n'est jamais devinée : elle est
// rendue telle quelle et signalée dans `unknown`, pour que l'appelant puisse renoncer. Cas vérifiés : latex-math.cases.json
// (chaque résultat est aussi compilé par le vrai Typst dans crates/typhive-core/tests/quick_fix.rs).

const SYMBOLS: Record<string, string> = {
  alpha: "alpha", beta: "beta", gamma: "gamma", delta: "delta", epsilon: "epsilon.alt", varepsilon: "epsilon", zeta: "zeta", eta: "eta", theta: "theta", vartheta: "theta.alt",
  iota: "iota", kappa: "kappa", lambda: "lambda", mu: "mu", nu: "nu", xi: "xi", pi: "pi", rho: "rho", sigma: "sigma", tau: "tau", upsilon: "upsilon", phi: "phi.alt", varphi: "phi", chi: "chi", psi: "psi", omega: "omega",
  Gamma: "Gamma", Delta: "Delta", Theta: "Theta", Lambda: "Lambda", Xi: "Xi", Pi: "Pi", Sigma: "Sigma", Phi: "Phi", Psi: "Psi", Omega: "Omega",
  times: "times", cdot: "dot", div: "div", pm: "plus.minus", mp: "minus.plus", ast: "ast", circ: "compose", oplus: "plus.o", otimes: "times.o",
  leq: "<=", le: "<=", geq: ">=", ge: ">=", neq: "!=", ne: "!=", approx: "approx", equiv: "equiv", sim: "tilde.op", propto: "prop", ll: "<<", gg: ">>",
  infty: "infinity", partial: "partial", nabla: "nabla", ell: "ell", hbar: "planck", degree: "degree", prime: "prime", emptyset: "emptyset", varnothing: "emptyset",
  sum: "sum", prod: "product", int: "integral", iint: "integral.double", oint: "integral.cont", to: "->", rightarrow: "->", leftarrow: "<-", mapsto: "|->", leftrightarrow: "<->",
  Rightarrow: "=>", Leftarrow: "arrow.l.double", Leftrightarrow: "<=>", implies: "==>", iff: "<==>", longrightarrow: "-->", uparrow: "arrow.t", downarrow: "arrow.b",
  in: "in", notin: "in.not", ni: "in.rev", subset: "subset", subseteq: "subset.eq", supset: "supset", supseteq: "supset.eq", cup: "union", cap: "inter", setminus: "without",
  forall: "forall", exists: "exists", neg: "not", lnot: "not", land: "and", wedge: "and", lor: "or", vee: "or", perp: "perp", parallel: "parallel", angle: "angle", mid: "|",
  ldots: "dots", dots: "dots", cdots: "dots.c", vdots: "dots.v", ddots: "dots.down", langle: "chevron.l", rangle: "chevron.r", lfloor: "floor.l", rfloor: "floor.r", lceil: "ceil.l", rceil: "ceil.r",
  quad: "quad", qquad: "wide", lbrace: "{", rbrace: "}", vert: "|", Vert: "||",
};
const OPERATORS = ["sin", "cos", "tan", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "ln", "log", "exp", "lim", "max", "min", "sup", "inf", "det", "dim", "ker", "gcd", "deg", "arg"];
/** \commande{x} → fonction(x). */
const WRAP: Record<string, string> = {
  vec: "arrow", overrightarrow: "arrow", hat: "hat", widehat: "hat", bar: "overline", overline: "overline", underline: "underline", tilde: "tilde", widetilde: "tilde", dot: "dot", ddot: "dot.double",
  mathbf: "bold", boldsymbol: "bold", bm: "bold", mathcal: "cal", mathfrak: "frak", mathsf: "sans", mathtt: "mono", mathit: "italic", overbrace: "overbrace", underbrace: "underbrace", cancel: "cancel",
};
const TEXT = new Set(["text", "textrm", "textnormal", "mathrm", "textbf", "textit", "mbox"]);
const FRAC = new Set(["frac", "dfrac", "tfrac", "cfrac"]);
const MATRIX: Record<string, string> = { pmatrix: "", matrix: "delim: #none, ", bmatrix: 'delim: "[", ', Bmatrix: 'delim: "{", ', vmatrix: 'delim: "|", ', Vmatrix: 'delim: "||", ' };
const PLAIN_ENVS = new Set(["align", "align*", "aligned", "equation", "equation*", "gather", "gather*", "split"]);
const SPACES: Record<string, string> = { ",": " thin ", ":": " med ", ";": " thick ", "!": "", " ": " ", "%": "%", "{": "{", "}": "}", "#": "\\#", "$": "\\$", "&": "\\&", _: "\\_", "|": "||" };

/** Mots que Typst connaît déjà dans une formule : gardés tels quels quand une formule mélange LaTeX et Typst. */
const KNOWN = new Set([...Object.values(SYMBOLS).filter((s) => /^[a-zA-Z]+$/.test(s)), ...OPERATORS, ...Object.values(WRAP), "sqrt", "root", "frac", "mat", "vec", "cases", "binom", "abs", "norm", "dif", "upright", "op", "RR", "NN", "ZZ", "QQ", "CC", "thin"]);

const str = (s: string) => `"${s.replace(/\\([%#$&_{}])/g, "$1").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
/** Virgule et point-virgule au premier niveau : ils sépareraient les arguments d'une fonction Typst. */
function arg(s: string): string {
  let depth = 0, quoted = false, out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === "\\" && i + 1 < s.length) { out += c + s[++i]!; continue; }
    if (c === '"') quoted = !quoted;
    else if (!quoted && "([{".includes(c)) depth++;
    else if (!quoted && ")]}".includes(c)) depth--;
    out += !quoted && depth <= 0 && (c === "," || c === ";") ? "\\" + c : c;
  }
  return out.trim();
}
const tidy = (s: string) => s.replace(/ {2,}/g, " ").trim();
/** Un seul élément : pas besoin de parenthèses autour. */
const single = (s: string) => /^([\p{L}\p{N}]+(\.[\p{L}\p{N}]+)*|"[^"]*"|[\p{L}]+(\.[a-z]+)*\([^()]*\))$/u.test(s);

/** Coupe à chaque séparateur, mais pas à l'intérieur d'accolades ni d'un \begin…\end. */
function split(s: string, sep: RegExp): string[] {
  const out = [""];
  for (let i = 0, depth = 0; i < s.length; ) {
    const rest = s.slice(i);
    const cut = depth === 0 ? sep.exec(rest) : null;
    if (cut) { out.push(""); i += cut[0].length; continue; }
    const bit = /^\\(begin|end)\{[^}]*\}|^\\[^]|^[^]/.exec(rest)!;
    if (bit[1]) depth += bit[1] === "begin" ? 1 : -1;
    else if (bit[0] === "{") depth++;
    else if (bit[0] === "}") depth--;
    out[out.length - 1] += bit[0];
    i += bit[0].length;
  }
  return out;
}

export interface LatexResult { typst: string; unknown: string[] }

/** `src` : le contenu de la formule, sans ses `$` ni `\[ … \]`. */
export function latexMathToTypst(src: string): LatexResult {
  const unknown: string[] = [];
  let i = 0;

  const skip = () => { while (/\s/.test(src[i] ?? "")) i++; };
  /** Contenu brut entre accolades (ou crochets), sans le traduire. */
  const raw = (open: string, close: string): string | null => {
    skip();
    if (src[i] !== open) return null;
    const start = ++i;
    for (let depth = 1; i < src.length; i++) {
      if (src[i] === "\\") { i++; continue; }
      if (src[i] === open) depth++;
      else if (src[i] === close && --depth === 0) return src.slice(start, i++);
    }
    return src.slice(start);
  };
  const nested = (s: string) => {
    const r = latexMathToTypst(s);
    unknown.push(...r.unknown);
    return r.typst;
  };
  /** L'argument qui suit : `{…}`, une commande, ou un seul caractère. */
  const next = (): string => {
    const g = raw("{", "}");
    if (g !== null) return nested(g);
    if (src[i] === "\\") return tidy(command());
    return src[i] === undefined ? '""' : src[i++]!;
  };
  const rows = (body: string, f: (cells: string[]) => string, sep: string) =>
    split(body, /^\\\\(?:\[[^\]]*\])?/).map((r) => r.replace(/\\hline/g, "").trim()).filter(Boolean).map((r) => f(split(r, /^&/).map((c) => arg(nested(c))))).join(sep);

  function command(): string {
    i++; // « \ »
    const name = /^[A-Za-z]+\*?/.exec(src.slice(i))?.[0];
    if (!name) {
      const c = src[i++] ?? "";
      if (c === "\\") { raw("[", "]"); return " \\ "; }
      if (c === "[" || c === "]" || c === "(" || c === ")") return "";
      return SPACES[c] ?? `\\${c}`;
    }
    i += name.length;
    if (FRAC.has(name)) {
      const [a, b] = [next(), next()];
      return ` ${single(a) ? a : `(${a})`}/${single(b) ? b : `(${b})`} `;
    }
    if (name === "sqrt") {
      const n = raw("[", "]");
      return n === null ? ` sqrt(${arg(next())}) ` : ` root(${arg(nested(n))}, ${arg(next())}) `;
    }
    if (TEXT.has(name)) return ` ${str(raw("{", "}") ?? "")} `;
    if (name === "operatorname" || name === "operatorname*") return ` op(${str(raw("{", "}") ?? "")}${name.endsWith("*") ? ", limits: #true" : ""}) `;
    if (name === "mathbb") {
      const x = next();
      return /^[NZQRC]$/.test(x) ? ` ${x}${x} ` : ` bb(${arg(x)}) `;
    }
    if (name === "binom") return ` binom(${arg(next())}, ${arg(next())}) `;
    if (Object.hasOwn(WRAP, name)) return ` ${WRAP[name]}(${arg(next())}) `;
    if (name === "left" || name === "right" || /^[bB]igg?[lr]?$/.test(name)) {
      skip();
      if (src[i] === ".") { i++; return ""; }
      return src[i] === "\\" ? command() : src[i] === undefined ? "" : src[i++]!;
    }
    if (name === "begin") {
      const env = raw("{", "}") ?? "";
      const end = `\\end{${env}}`;
      // Le même environnement peut être imbriqué (matrice dans une matrice).
      let at = i, depth = 1;
      const marks = new RegExp(`\\\\(begin|end)\\{${env.replace(/\*/g, "\\*")}\\}`, "g");
      marks.lastIndex = i;
      for (let m; depth > 0 && (m = marks.exec(src)); ) { depth += m[1] === "begin" ? 1 : -1; at = m.index; }
      const body = src.slice(i, depth === 0 ? at : src.length);
      i = depth === 0 ? at + end.length : src.length;
      if (Object.hasOwn(MATRIX, env)) return ` mat(${MATRIX[env]}${rows(body, (c) => c.join(", "), "; ")}) `;
      if (env === "cases") return ` cases(${rows(body, (c) => c.join(" & "), ", ")}) `;
      if (PLAIN_ENVS.has(env)) return ` ${nested(body)} `;
      unknown.push(`\\begin{${env}}`);
      return `\\begin{${env}}${body}${end}`;
    }
    if (name === "label" || name === "tag") { raw("{", "}"); return ""; }
    if (name === "limits" || name === "nolimits" || name === "displaystyle" || name === "textstyle" || name === "nonumber") return "";
    if (OPERATORS.includes(name)) return ` ${name} `;
    if (Object.hasOwn(SYMBOLS, name)) return ` ${SYMBOLS[name]} `;
    unknown.push("\\" + name);
    return `\\${name}`;
  }

  let out = "";
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") { out += command(); continue; }
    if (c === "{") { out += ` ${nested(raw("{", "}") ?? "")} `; continue; }
    if (c === "^" || c === "_") {
      i++;
      const x = next();
      // « x^2 y » : l'espace évite que Typst prenne aussi ce qui suit.
      out = out.trimEnd() + c + (/^(\p{L}+|\p{N}+|"[^"]*"|\*)$/u.test(x) ? x : `(${x})`) + " ";
      continue;
    }
    if (c === '"') { const end = src.indexOf('"', i + 1); const stop = end < 0 ? src.length : end + 1; out += src.slice(i, stop); i = stop; continue; }
    const word = /^[A-Za-z]{2,}/.exec(src.slice(i))?.[0];
    // « ab » = a × b en LaTeX ; pour Typst, « ab » serait une variable inconnue.
    if (word) { out += KNOWN.has(word) ? word : [...word].join(" "); i += word.length; continue; }
    out += c === "/" ? "\\/" : c === "~" ? " " : c;
    i++;
  }
  return { typst: tidy(out).replace(/ ([,;.)\]])/g, "$1").replace(/([([]) /g, "$1"), unknown: [...new Set(unknown)] };
}
