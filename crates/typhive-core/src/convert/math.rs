//! Formulas: shared building blocks (text → Typst, grouping) and reading those of Word and PowerPoint (OMML).
//! Commas, semicolons, colons and parentheses stay markers until we know where they land:
//! in function arguments, they must be escaped.
use super::office::*;

const COMMA: char = '\u{E000}';
const SEMI: char = '\u{E001}';
const COLON: char = '\u{E002}';
const OPEN: [(char, char); 3] = [('\u{E010}', '('), ('\u{E012}', '['), ('\u{E014}', '{')];
const CLOSE: [(char, char); 3] = [('\u{E011}', ')'), ('\u{E013}', ']'), ('\u{E015}', '}')];

/// Between an equation and the number Word writes at its right ("E = mc²#(1)").
pub const NUMBER: char = '\u{E021}';

/// Functions that Typst sets upright.
pub const FUNCTIONS: &[&str] = &[
    "arccos", "arcsin", "arctan", "arg", "cos", "cosh", "cot", "coth", "csc", "csch", "ctg", "deg", "det", "dim", "exp", "gcd", "lcm", "hom", "id", "im", "inf", "ker",
    "lg", "lim", "liminf", "limsup", "ln", "log", "max", "min", "mod", "Pr", "sec", "sech", "sin", "sinc", "sinh", "sup", "tan", "tanh", "tg", "tr",
];

/// Unicode mathematical letters ("𝑥", "𝐱", "ℝ") → the plain letter and its style.
fn plain_letter(c: char) -> (char, &'static str) {
    const STYLES: [&str; 13] = ["bold", "", "bold", "cal", "cal", "frak", "bb", "frak", "sans", "sans", "sans", "sans", "mono"];
    const GREEK: &str = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ";
    let n = c as u32;
    match c {
        'ℎ' => ('h', ""), 'ℂ' => ('C', "bb"), 'ℍ' => ('H', "bb"), 'ℕ' => ('N', "bb"), 'ℙ' => ('P', "bb"), 'ℚ' => ('Q', "bb"), 'ℝ' => ('R', "bb"), 'ℤ' => ('Z', "bb"),
        'ℬ' => ('B', "cal"), 'ℰ' => ('E', "cal"), 'ℱ' => ('F', "cal"), 'ℋ' => ('H', "cal"), 'ℐ' => ('I', "cal"), 'ℒ' => ('L', "cal"), 'ℳ' => ('M', "cal"), 'ℛ' => ('R', "cal"), 'ℯ' => ('e', "cal"), 'ℊ' => ('g', "cal"), 'ℴ' => ('o', "cal"),
        'ℭ' => ('C', "frak"), 'ℌ' => ('H', "frak"), 'ℑ' => ('I', "frak"), 'ℜ' => ('R', "frak"), 'ℨ' => ('Z', "frak"), '𝚤' => ('ı', ""), '𝚥' => ('ȷ', ""),
        _ if (0x1D400..0x1D6A4).contains(&n) => { let (k, l) = ((n - 0x1D400) / 52, (n - 0x1D400) % 52); (char::from(if l < 26 { b'A' + l as u8 } else { b'a' + (l - 26) as u8 }), STYLES[k as usize]) }
        _ if (0x1D6A8..0x1D7CA).contains(&n) => { let (k, l) = ((n - 0x1D6A8) / 58, (n - 0x1D6A8) % 58); (GREEK.chars().nth(l as usize).unwrap_or(c), if k == 1 { "" } else { "bold" }) }
        _ if (0x1D7CE..0x1D800).contains(&n) => (char::from(b'0' + ((n - 0x1D7CE) % 10) as u8), ["bold", "bb", "sans", "bold", "mono"][((n - 0x1D7CE) / 10) as usize]),
        _ => (c, ""),
    }
}

/// Common signs, written as they are typed in Typst.
fn word(c: char) -> Option<&'static str> {
    Some(match c {
        'α' => "alpha", 'β' => "beta", 'γ' => "gamma", 'δ' => "delta", 'ε' => "epsilon", 'ϵ' => "epsilon.alt", 'ζ' => "zeta", 'η' => "eta", 'θ' => "theta", 'ϑ' => "theta.alt", 'ι' => "iota", 'κ' => "kappa", 'λ' => "lambda",
        'μ' => "mu", 'ν' => "nu", 'ξ' => "xi", 'π' => "pi", 'ρ' => "rho", 'σ' => "sigma", 'τ' => "tau", 'υ' => "upsilon", 'φ' => "phi", 'ϕ' => "phi.alt", 'χ' => "chi", 'ψ' => "psi", 'ω' => "omega",
        'Γ' => "Gamma", 'Δ' | '∆' => "Delta", 'Θ' => "Theta", 'Λ' => "Lambda", 'Ξ' => "Xi", 'Π' => "Pi", 'Σ' => "Sigma", 'Φ' => "Phi", 'Ψ' => "Psi", 'Ω' => "Omega",
        '∑' => "sum", '∏' => "product", '∫' => "integral", '∬' => "integral.double", '∭' => "integral.triple", '∮' => "integral.cont", '∞' => "infinity", '∂' => "partial", '∇' => "nabla",
        '≤' => "<=", '≥' => ">=", '≠' => "!=", '→' => "->", '⇒' => "=>", '⇔' => "<=>", '↦' => "|->", '⋅' => "dot.op", '×' => "times", '±' => "plus.minus", '∈' => "in", '∉' => "in.not", '⊂' => "subset", '⊆' => "subset.eq", '∪' => "union", '∩' => "inter",
        '∀' => "forall", '∃' => "exists", '≈' => "approx", '≡' => "equiv", '∼' => "tilde.op", '∝' => "prop", '∅' => "emptyset", '…' => "dots", '⋯' => "dots.c", '⋮' => "dots.v", '⋱' => "dots.down", '′' => "'", '″' => "''",
        _ => return None,
    })
}

/// Characters of a formula → Typst. `upright`: set upright (a word is a word there, not a product of letters).
pub fn chars(s: &str, upright: bool) -> String {
    if let Some(at) = s.char_indices().find(|(_, c)| !plain_letter(*c).1.is_empty()).map(|p| p.0) {
        // Runs of the same style together: "bold(x y)".
        let style = plain_letter(s[at..].chars().next().unwrap()).1;
        let end = s[at..].char_indices().find(|(_, c)| plain_letter(*c).1 != style).map_or(s.len(), |p| at + p.0);
        let inner: String = s[at..end].chars().map(|c| plain_letter(c).0).collect();
        let parts = [chars(&s[..at], upright), format!("{style}({})", chars(&inner, false)), chars(&s[end..], upright)];
        return parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" ");
    }
    let c: Vec<char> = s.chars().map(|c| plain_letter(c).0).collect();
    let (mut out, mut i) = (Vec::<String>::new(), 0);
    while i < c.len() {
        let ch = c[i];
        let run = |ok: &dyn Fn(char) -> bool| c[i..].iter().take_while(|c| ok(**c)).collect::<String>();
        if ch.is_ascii_digit() {
            let mut n = run(&|c| c.is_ascii_digit() || c == '.' || c == ',');
            while n.ends_with(['.', ',']) {
                n.pop();
            }
            i += n.len();
            out.push(if n.contains(',') { format!("\"{n}\"") } else { n });
            continue;
        }
        if ch.is_alphabetic() && upright && word(ch).is_none() {
            let w = run(&|c| c.is_alphabetic());
            i += w.chars().count();
            out.push(if FUNCTIONS.contains(&w.as_str()) { w } else if w.chars().count() == 1 { format!("upright({w})") } else { format!("\"{w}\"") });
            continue;
        }
        if c[i..].starts_with(&['.', '.', '.']) {
            i += 3;
            out.push("dots".into());
            continue;
        }
        i += 1;
        out.push(match ch {
            ',' => COMMA.into(),
            ';' => SEMI.into(),
            ':' => COLON.into(),
            '_' | '^' | '&' | '#' | '$' | '"' | '\\' | '/' | '~' | '`' | '@' => format!("\\{ch}"),
            '\u{2061}'..='\u{2064}' | '\u{200B}' | '\u{FEFF}' => continue,
            '\u{2003}' => "quad".into(),
            '\u{2212}' => "-".into(),
            c if c.is_whitespace() || c.is_control() => continue,
            c => match OPEN.iter().chain(&CLOSE).find(|p| p.1 == c) {
                Some(p) => p.0.into(),
                None => word(c).map_or_else(|| c.into(), String::from),
            },
        });
    }
    out.join(" ")
}

/// End of a row: a parenthesis paired within the same row stays a real parenthesis (it grows with its content).
pub fn row(s: &str) -> String {
    let mut c: Vec<char> = s.chars().collect();
    let mut open: Vec<usize> = vec![];
    for i in 0..c.len() {
        if OPEN.iter().any(|p| p.0 == c[i]) {
            open.push(i);
        } else if let Some(k) = CLOSE.iter().position(|p| p.0 == c[i]) {
            if let Some(&j) = open.last().filter(|&&j| c[j] == OPEN[k].0) {
                open.pop();
                c[j] = OPEN[k].1;
                c[i] = CLOSE[k].1;
            }
        }
    }
    let mut out = String::new();
    for ch in c {
        match OPEN.iter().chain(&CLOSE).find(|p| p.0 == ch) {
            Some(p) => out.extend(['\\', p.1]),
            None => out.push(ch),
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Function argument: ",", ";" and ":" would have a meaning there.
pub fn arg(s: &str) -> String {
    let s = row(s).replace(COMMA, "\\,").replace(SEMI, "\\;").replace(COLON, "\\:");
    if s.is_empty() { "\"\"".into() } else { s }
}

/// Finished formula.
pub fn done(s: &str) -> String {
    row(s).replace(&format!(" {COMMA}"), ",").replace(COMMA, ",").replace(&format!(" {SEMI}"), ";").replace(SEMI, ";").replace(COLON, ":")
}

/// Superscript or subscript: in parentheses (which Typst does not display) if it has several parts.
pub fn script(sign: char, s: &str) -> String {
    let r = row(s);
    let simple = !r.is_empty() && (r.chars().all(|c| c.is_ascii_alphanumeric()) || r.chars().count() == 1 && !r.contains([COMMA, SEMI, COLON]) || !r.is_empty() && r.chars().all(|c| c == '\'') && sign == '^');
    if simple && r.starts_with('\'') { return r }
    if simple { format!("{sign}{r}") } else { format!("{sign}({})", if r.is_empty() { "\"\"".into() } else { r }) }
}

/// Base of an exponent.
pub fn base(s: &str) -> String {
    let r = row(s);
    if r.is_empty() { "\"\"".into() } else { r }
}

/// Between two growing signs; "": no sign on that side.
pub fn delimited(open: &str, close: &str, body: &str) -> String {
    let body = row(body);
    let sign = |s: &str| match s {
        "" => String::new(),
        "(" | ")" | "[" | "]" | "{" | "}" => format!("\\{s}"),
        s => s.to_string(),
    };
    match (open, close) {
        ("(", ")") | ("[", "]") | ("{", "}") => format!("{open}{body}{close}"),
        ("|", "|") | ("∣", "∣") => format!("abs({})", arg(&body)),
        ("‖", "‖") | ("∥", "∥") => format!("norm({})", arg(&body)),
        ("⌊", "⌋") => format!("floor({})", arg(&body)),
        ("⌈", "⌉") => format!("ceil({})", arg(&body)),
        _ => format!("lr({} {} {})", sign(open), arg(&body), sign(close)).replace("  ", " "),
    }
}

pub fn accent(mark: &str) -> Option<&'static str> {
    Some(match mark.chars().next()? {
        '\u{302}' | '^' | 'ˆ' => "hat",
        '\u{303}' | '~' | '˜' => "tilde",
        '\u{304}' | '\u{305}' | '¯' | '‾' => "macron",
        '\u{20D7}' | '→' => "arrow",
        '\u{20D6}' | '←' => "arrow.l",
        '\u{307}' | '˙' => "dot",
        '\u{308}' | '¨' => "dot.double",
        '\u{20DB}' => "dot.triple",
        '\u{30C}' | 'ˇ' => "caron",
        '\u{306}' | '˘' => "breve",
        '\u{301}' | '´' => "acute",
        '\u{300}' | '`' => "grave",
        '\u{30A}' | '˚' => "circle",
        _ => return None,
    })
}

/// `m:oMath` → Typst formula (without the `$`).
pub fn omml(n: Node<'_, '_>) -> String {
    done(&seq(n))
}

fn seq(n: Node<'_, '_>) -> String {
    let parts: Vec<String> = n.children().filter(Node::is_element).map(one).filter(|s| !s.is_empty()).collect();
    row(&parts.join(" "))
}
fn part(n: Node<'_, '_>, name: &str) -> String {
    child(n, name).map(seq).unwrap_or_default()
}
fn prop<'a>(n: Node<'a, '_>, pr: &str, name: &str) -> Option<&'a str> {
    down(n, &[pr, name]).map(|p| at(p, "val").unwrap_or("1"))
}

fn one(n: Node<'_, '_>) -> String {
    match n.tag_name().name() {
        "r" => run(n),
        "f" => {
            let (a, b) = (part(n, "num"), part(n, "den"));
            match prop(n, "fPr", "type") {
                Some("lin") => format!("{a} \\/ {b}"),
                Some("noBar") => format!("mat(delim: #none, {}; {})", arg(&a), arg(&b)),
                _ => format!("frac({}, {})", arg(&a), arg(&b)),
            }
        }
        "sSup" => format!("{}{}", base(&part(n, "e")), script('^', &part(n, "sup"))),
        "sSub" => format!("{}{}", base(&part(n, "e")), script('_', &part(n, "sub"))),
        "sSubSup" => format!("{}{}{}", base(&part(n, "e")), script('_', &part(n, "sub")), script('^', &part(n, "sup"))),
        "sPre" => format!("attach({}, tl: {}, bl: {})", arg(&part(n, "e")), arg(&part(n, "sup")), arg(&part(n, "sub"))),
        "rad" => {
            let deg = part(n, "deg");
            if deg.is_empty() { format!("sqrt({})", arg(&part(n, "e"))) } else { format!("root({}, {})", arg(&deg), arg(&part(n, "e"))) }
        }
        "nary" => {
            let sign = prop(n, "naryPr", "chr").unwrap_or("∫");
            let (a, b) = (part(n, "sub"), part(n, "sup"));
            let mut s = if sign.is_empty() { "\"\"".into() } else { chars(sign, false) };
            if !a.is_empty() { s += &script('_', &a) }
            if !b.is_empty() { s += &script('^', &b) }
            format!("{s} {}", part(n, "e"))
        }
        "d" => {
            let sign = |k| down(n, &["dPr", k]).map(|p| at(p, "val").unwrap_or(""));
            let (open, close) = (sign("begChr").unwrap_or("("), sign("endChr").unwrap_or(")"));
            let list: Vec<Node<'_, '_>> = kids(n, "e").collect();
            if let [e] = list[..] {
                let inner: Vec<Node<'_, '_>> = e.children().filter(|c| c.is_element() && c.tag_name().name() != "ctrlPr").collect();
                if let [i] = inner[..] {
                    if is(i, "m") && ["(", "[", "{", "|", "‖"].contains(&open) && !close.is_empty() {
                        return matrix(i, &format!("\"{open}\""));
                    }
                    if is(i, "eqArr") && open == "{" && close.is_empty() {
                        return format!("cases({})", kids(i, "e").map(|e| arg(&seq(e))).collect::<Vec<_>>().join(", "));
                    }
                    if is(i, "m") && open == "{" && close.is_empty() {
                        return format!("cases({})", kids(i, "mr").map(|r| arg(&kids(r, "e").map(seq).collect::<Vec<_>>().join(" & "))).collect::<Vec<_>>().join(", "));
                    }
                    if is(i, "f") && open == "(" && prop(i, "fPr", "type") == Some("noBar") {
                        return format!("binom({}, {})", arg(&part(i, "num")), arg(&part(i, "den")));
                    }
                }
            }
            let sep = sign("sepChr").filter(|s| !s.is_empty()).unwrap_or("|");
            delimited(open, close, &list.into_iter().map(seq).collect::<Vec<_>>().join(&format!(" {} ", chars(sep, false))))
        }
        "m" => matrix(n, "#none"),
        "eqArr" => {
            let list: Vec<Node<'_, '_>> = kids(n, "e").collect();
            // One line with "#": what follows is the number of the equation.
            if let [e] = list[..] {
                let sharp = |r: &Node<'_, '_>| is(*r, "r") && kids(*r, "t").any(|t| t.text().is_some_and(|t| t.contains('#')));
                let all: Vec<Node<'_, '_>> = e.children().filter(Node::is_element).collect();
                if let Some(k) = all.iter().position(|r| sharp(r)) {
                    let body: Vec<String> = all[..=k].iter().map(|c| one(*c)).filter(|s| !s.is_empty()).collect();
                    return format!("{}{NUMBER}", row(&body.join(" ")));
                }
            }
            list.into_iter().map(seq).collect::<Vec<_>>().join(" \\ ")
        }
        "func" => format!("{} {}", child(n, "fName").map(func_name).unwrap_or_default(), part(n, "e")),
        // A brace and its text: Typst has a place for it.
        "limLow" | "limUpp" if braced(n) => {
            let b = part(n, "e");
            format!("{}, {})", b.strip_suffix(')').unwrap_or(&b), arg(&part(n, "lim")))
        }
        "limLow" => format!("{}{}", limits(&part(n, "e")), script('_', &part(n, "lim"))),
        "limUpp" => format!("{}{}", limits(&part(n, "e")), script('^', &part(n, "lim"))),
        "acc" => {
            let e = arg(&part(n, "e"));
            match prop(n, "accPr", "chr").map_or(Some("hat"), accent) {
                Some(a) => format!("{a}({e})"),
                None => row(&e),
            }
        }
        "bar" => format!("{}({})", if prop(n, "barPr", "pos") == Some("top") { "overline" } else { "underline" }, arg(&part(n, "e"))),
        "groupChr" => {
            let top = prop(n, "groupChrPr", "pos") == Some("top");
            let name = match prop(n, "groupChrPr", "chr").unwrap_or("⏟") { "⏞" => "overbrace", "⏟" => "underbrace", _ if top => "overline", _ => "underline" };
            format!("{name}({})", arg(&part(n, "e")))
        }
        "phant" => format!("#hide[${}$]", done(&part(n, "e"))),
        "box" | "borderBox" => part(n, "e"),
        "oMath" | "ins" | "smartTag" | "sdt" | "sdtContent" => seq(n),
        _ => String::new(),
    }
}

/// Text above "⏞" or below "⏟", and nothing else under the brace.
fn braced(n: Node<'_, '_>) -> bool {
    let inner: Vec<Node<'_, '_>> = child(n, "e").map(|e| e.children().filter(|c| c.is_element() && !is(*c, "ctrlPr")).collect()).unwrap_or_default();
    matches!(inner[..], [g] if is(g, "groupChr")) && part(n, "e").starts_with(if is(n, "limUpp") { "overbrace(" } else { "underbrace(" })
}

/// Function name: upright even if Word did not say so.
fn func_name(n: Node<'_, '_>) -> String {
    let text: String = n.children().filter(|c| is(*c, "r")).flat_map(|r| kids(r, "t")).filter_map(|t| t.text()).collect();
    if FUNCTIONS.contains(&text.trim()) { text.trim().to_string() } else { seq(n) }
}
fn limits(e: &str) -> String {
    let e = base(e);
    if FUNCTIONS.contains(&e.as_str()) || e.starts_with("overbrace(") || e.starts_with("underbrace(") { e } else { format!("limits({})", arg(&e)) }
}

fn matrix(n: Node<'_, '_>, delim: &str) -> String {
    let rows: Vec<String> = kids(n, "mr").map(|r| kids(r, "e").map(|e| { let s = arg(&seq(e)); if s == "\"\"" { String::new() } else { s } }).collect::<Vec<_>>().join(", ")).collect();
    format!("mat(delim: {delim}, {})", rows.join("; "))
}

fn run(n: Node<'_, '_>) -> String {
    let text: String = n.children().filter_map(|c| match c.tag_name().name() { "t" => c.text().map(str::to_string), "br" => Some("\u{E020}".into()), _ => None }).collect();
    if prop(n, "rPr", "nor").is_some_and(|v| v != "0") {
        return if text.trim().is_empty() { String::new() } else { super::typ::string(&text) };
    }
    let sty = prop(n, "rPr", "sty");
    let upright = sty == Some("p") || sty == Some("b");
    // "&": alignment of multi-line equations. "#": equation number, which Typst can do by itself.
    let text = text.split('#').next().unwrap_or_default();
    let mut s = text.split('\u{E020}').map(|l| l.split('&').map(|p| chars(p, upright)).collect::<Vec<_>>().join(" & ")).collect::<Vec<_>>().join(" \\ ");
    if let Some(f) = match prop(n, "rPr", "scr") { Some("double-struck") => Some("bb"), Some("script") => Some("cal"), Some("fraktur") => Some("frak"), Some("sans-serif") => Some("sans"), Some("monospace") => Some("mono"), _ => None } {
        s = format!("{f}({})", arg(&chars(text, false)));
    }
    if matches!(sty, Some("b" | "bi")) && !s.is_empty() {
        s = format!("bold({})", arg(&s));
    }
    s
}
