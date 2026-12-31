//! LaTeX → Typst. Our own reader: headings, lists, tables, figures, formulas, references, bibliography and user commands
//! (`\newcommand`). What is unknown keeps its text and appears in the report: nothing disappears silently.
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use super::math;
use super::typ::{self, Cell, Fmt, Piece, Table};
use super::{Imported, Look, Pictures};
use crate::error::{Error, Result};

const MAX: usize = 20_000_000;
/// Code kept as is (verbatim, listings): removed before any reading, then put back.
const KEEP: char = '\u{E100}';

struct Tex<'d> {
    dir: &'d Path,
    folders: Vec<String>,
    kept: Vec<(bool, String, String)>,
    pics: Pictures,
    notes: BTreeMap<String, usize>,
    shift: usize,
    theorems: HashMap<String, String>,
    /// Labels placed on something Typst can number.
    labels: HashSet<String>,
    keys: HashSet<String>,
    items: Vec<String>,
    bib: Vec<String>,
    title: [Option<String>; 3],
    slides: bool,
    depth: usize,
    /// Contents being read (the document, then the files it includes): a file including itself is not read again.
    open: Vec<Vec<u8>>,
}

#[derive(Default)]
struct Flow {
    out: Vec<String>,
    cur: Vec<Piece>,
    align: Option<&'static str>,
}

impl Flow {
    fn flush(&mut self) {
        let s = typ::pieces(&std::mem::take(&mut self.cur));
        let s = s.trim().trim_end_matches('\\').trim();
        if !s.is_empty() {
            let s = typ::line_start(s);
            self.out.push(match self.align { Some(a) => format!("#align({a}){}", typ::content(&s)), None => s });
        }
    }
    fn block(&mut self, s: String) {
        self.flush();
        if !s.trim().is_empty() { self.out.push(s) }
    }
    fn done(mut self) -> String {
        self.flush();
        self.out.join("\n\n")
    }
}

// ───────────── reading the LaTeX text ─────────────

/// End of the group opened at `i` (after the brace). A brace preceded by "\" does not count.
fn close(c: &[char], mut i: usize, open: char, shut: char) -> usize {
    let mut n = 1;
    while i < c.len() {
        match c[i] {
            '\\' => i += 1,
            x if x == shut && (shut == '}' || n == 1) => { n -= 1; if n == 0 { return i } }
            x if x == open && open == '{' => n += 1,
            '{' => { i = close(c, i + 1, '{', '}') }
            _ => {}
        }
        i += 1;
    }
    c.len()
}

fn blank(c: &[char], i: &mut usize) {
    while *i < c.len() && c[*i].is_whitespace() { *i += 1 }
}

fn take(c: &[char], a: usize, b: usize) -> String {
    c[a.min(c.len())..b.min(c.len())].iter().collect()
}

/// Command name, "\" already consumed.
fn name(c: &[char], i: &mut usize) -> String {
    let a = *i;
    while *i < c.len() && c[*i].is_ascii_alphabetic() { *i += 1 }
    if *i == a && *i < c.len() { *i += 1 }
    take(c, a, *i)
}

/// Mandatory argument: `{…}`, a command, or a single character.
fn arg(c: &[char], i: &mut usize) -> String {
    blank(c, i);
    if *i >= c.len() { return String::new() }
    if c[*i] == '{' {
        let (a, b) = (*i + 1, close(c, *i + 1, '{', '}'));
        *i = (b + 1).min(c.len());
        return take(c, a, b);
    }
    let a = *i;
    *i += 1;
    if c[a] == '\\' { name(c, i); }
    take(c, a, *i)
}

/// Optional argument `[…]`.
fn opt(c: &[char], i: &mut usize) -> Option<String> {
    let mut k = *i;
    blank(c, &mut k);
    if c.get(k) != Some(&'[') { return None }
    let b = close(c, k + 1, '[', ']');
    if b >= c.len() { return None }
    *i = b + 1;
    Some(take(c, k + 1, b))
}

/// Content of an open environment ("\begin{x}" already consumed), up to its `\end`.
fn body(c: &[char], i: &mut usize, env: &str) -> String {
    let (begin, end): (Vec<char>, Vec<char>) = (format!("\\begin{{{env}}}").chars().collect(), format!("\\end{{{env}}}").chars().collect());
    let (a, mut n) = (*i, 1);
    while *i < c.len() {
        if c[*i] == '\\' {
            if c[*i..].starts_with(&end) {
                n -= 1;
                if n == 0 { let s = take(c, a, *i); *i += end.len(); return s }
            } else if c[*i..].starts_with(&begin) { n += 1 } else { *i += 1 }
        }
        *i += 1;
    }
    take(c, a, c.len())
}

/// Splits where `cut` gives the separator length, outside groups and environments.
fn split(s: &str, cut: impl Fn(&[char]) -> usize) -> Vec<String> {
    let c: Vec<char> = s.chars().collect();
    let (mut out, mut a, mut i, mut deep) = (vec![], 0, 0, 0usize);
    while i < c.len() {
        let n = if deep == 0 { cut(&c[i..]) } else { 0 };
        if n > 0 { out.push(take(&c, a, i)); i += n; a = i; continue }
        match c[i] {
            '{' => i = close(&c, i + 1, '{', '}'),
            '\\' => {
                if c[i..].starts_with(&['\\', 'b', 'e', 'g', 'i', 'n', '{']) { deep += 1 } else if c[i..].starts_with(&['\\', 'e', 'n', 'd', '{']) { deep = deep.saturating_sub(1) }
                i += 1;
            }
            _ => {}
        }
        i += 1;
    }
    out.push(take(&c, a, c.len()));
    out
}

fn rows(s: &str) -> Vec<String> {
    split(s, |c| if c.starts_with(&['\\', '\\']) { 2 } else if c.starts_with(&"\\tabularnewline".chars().collect::<Vec<_>>()) { 15 } else { 0 })
}
fn cells(s: &str) -> Vec<String> {
    split(s, |c| usize::from(c[0] == '&'))
}

/// Removes every `\name{…}` and returns their contents.
fn pull(s: &mut String, cmd: &str) -> Vec<String> {
    let c: Vec<char> = s.chars().collect();
    let (mut out, mut rest, mut i) = (vec![], String::new(), 0);
    while i < c.len() {
        if c[i] == '\\' {
            let a = i;
            i += 1;
            let n = name(&c, &mut i);
            if n == cmd {
                if c.get(i) == Some(&'*') { i += 1 }
                opt(&c, &mut i);
                out.push(arg(&c, &mut i));
            } else { rest.push_str(&take(&c, a, i)) }
            continue;
        }
        rest.push(c[i]);
        i += 1;
    }
    *s = rest;
    out
}

fn label_name(s: &str) -> String {
    let l: String = s.trim().chars().map(|c| if c.is_alphanumeric() || "_-:.".contains(c) { c } else { '-' }).collect();
    let l = l.trim_end_matches(['.', ':']).to_string();
    if l.is_empty() { "x".into() } else { l }
}

/// "3cm", "0.8\textwidth" → Typst length.
fn length(s: &str) -> Option<String> {
    let s = s.trim();
    let n = s.find(|c: char| !(c.is_ascii_digit() || ".-+".contains(c))).unwrap_or(s.len());
    let v: f64 = if n == 0 { 1.0 } else { s[..n].parse().ok()? };
    let unit = s[n..].trim();
    Some(match unit {
        "cm" | "mm" | "pt" | "in" | "em" => format!("{}{unit}", typ::num(v)),
        "ex" => format!("{}em", typ::num(v * 0.5)),
        u if ["\\textwidth", "\\linewidth", "\\columnwidth", "\\hsize"].iter().any(|w| u.starts_with(w)) => format!("{}%", typ::num(v * 100.0)),
        "\\baselineskip" => format!("{}em", typ::num(v * 1.2)),
        _ => return None,
    })
}

// ───────────── preparation: included files, comments, user commands ─────────────

fn decode(b: &[u8]) -> String {
    let s = String::from_utf8(b.to_vec()).unwrap_or_else(|_| b.iter().map(|c| *c as char).collect());
    s.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n")
}

impl Tex<'_> {
    fn note(&mut self, k: &str) {
        *self.notes.entry(k.to_string()).or_default() += 1;
    }

    /// Strips comments, sets code aside and inserts included files (only those in the document's folder).
    fn load(&mut self, text: &str, deep: usize) -> String {
        let c: Vec<char> = text.chars().collect();
        let (mut out, mut i) = (String::new(), 0);
        while i < c.len() {
            if c[i] == '%' {
                while i < c.len() && c[i] != '\n' { i += 1 }
                i += 1;
                // An empty line after a comment is still a paragraph change.
                while i < c.len() && c[i] != '\n' && c[i].is_whitespace() { i += 1 }
                continue;
            }
            if c[i] != '\\' { out.push(c[i]); i += 1; continue }
            let a = i;
            i += 1;
            let n = name(&c, &mut i);
            match n.as_str() {
                "begin" => {
                    let env = arg(&c, &mut i);
                    let bare = env.trim_end_matches('*');
                    if ["verbatim", "lstlisting", "minted", "Verbatim", "alltt"].contains(&bare) {
                        let o = if bare == "verbatim" { None } else { opt(&c, &mut i) };
                        let lang = if bare == "minted" { arg(&c, &mut i) } else { o.and_then(|o| o.split(',').find_map(|p| p.trim().strip_prefix("language=").map(|l| l.trim_matches(['{', '}']).to_lowercase()))).unwrap_or_default() };
                        let code = body(&c, &mut i, &env);
                        self.kept.push((true, lang, code.trim_matches('\n').to_string()));
                        out.push_str(&format!("\n\n{KEEP}{}{KEEP}\n\n", self.kept.len() - 1));
                    } else if bare == "comment" { body(&c, &mut i, &env); } else { out.push_str(&take(&c, a, i)) }
                }
                "verb" | "lstinline" => {
                    if c.get(i) == Some(&'*') { i += 1 }
                    if n == "lstinline" { opt(&c, &mut i); }
                    let Some(q) = c.get(i).copied() else { break };
                    let q = if q == '{' { '}' } else { q };
                    let e = c[i + 1..].iter().position(|x| *x == q).map(|p| p + i + 1).unwrap_or(c.len());
                    self.kept.push((false, String::new(), take(&c, i + 1, e)));
                    out.push_str(&format!("{KEEP}{}{KEEP}", self.kept.len() - 1));
                    i = e + 1;
                }
                "input" | "include" | "subfile" => {
                    let f = arg(&c, &mut i);
                    match self.file(f.trim(), &["tex", ""]).filter(|(_, b)| deep < 8 && out.len() < MAX && !self.open.contains(b)) {
                        Some((_, b)) => { self.open.push(b.clone()); let t = self.load(&decode(&b), deep + 1); self.open.pop(); out.push('\n'); out.push_str(&t); out.push('\n') }
                        None => self.note(&format!("missing:{}", f.trim())),
                    }
                }
                "endinput" => break,
                _ => out.push_str(&take(&c, a, i)),
            }
        }
        out
    }

    /// Neighbouring file, with or without extension; never outside the document's folder.
    fn file(&self, f: &str, ext: &[&str]) -> Option<(String, Vec<u8>)> {
        let base = self.dir.canonicalize().ok()?;
        for folder in std::iter::once("").chain(self.folders.iter().map(String::as_str)) {
            for e in ext {
                let n = format!("{folder}{f}{}", if e.is_empty() || f.to_lowercase().ends_with(&format!(".{e}")) { String::new() } else { format!(".{e}") });
                let Ok(p) = self.dir.join(&n).canonicalize() else { continue };
                if p.starts_with(&base) && p.is_file() {
                    if let Ok(b) = std::fs::read(&p) { return Some((n, b)) }
                }
            }
        }
        None
    }

    /// Applies the commands defined in the document.
    fn macros(&mut self, text: &str) -> String {
        let c: Vec<char> = text.chars().collect();
        let mut defs: HashMap<String, (usize, Option<String>, String)> = HashMap::new();
        let (mut out, mut i) = (String::new(), 0);
        while i < c.len() {
            if c[i] != '\\' { out.push(c[i]); i += 1; continue }
            let a = i;
            i += 1;
            let n = name(&c, &mut i);
            match n.as_str() {
                "newcommand" | "renewcommand" | "providecommand" | "DeclareRobustCommand" => {
                    if c.get(i) == Some(&'*') { i += 1 }
                    let k = arg(&c, &mut i).trim().trim_start_matches('\\').to_string();
                    let count = opt(&c, &mut i).and_then(|v| v.trim().parse().ok()).unwrap_or(0);
                    let first = opt(&c, &mut i);
                    let b = arg(&c, &mut i);
                    // Styling settings ("\renewcommand{\thesection}"): style.typ's business.
                    if n != "renewcommand" || !k.starts_with("the") { defs.insert(k, (count, first, b)); }
                }
                "def" | "gdef" => {
                    blank(&c, &mut i);
                    i += 1;
                    let k = name(&c, &mut i);
                    let p = i;
                    while i < c.len() && c[i] != '{' { i += 1 }
                    let count = take(&c, p, i).matches('#').count();
                    let b = arg(&c, &mut i);
                    defs.insert(k, (count, None, b));
                }
                "DeclareMathOperator" => {
                    let limits = c.get(i) == Some(&'*');
                    if limits { i += 1 }
                    let k = arg(&c, &mut i).trim().trim_start_matches('\\').to_string();
                    let b = arg(&c, &mut i);
                    defs.insert(k, (0, None, format!("\\operatorname{}{{{b}}}", if limits { "*" } else { "" })));
                }
                "newenvironment" | "renewenvironment" => {
                    arg(&c, &mut i); opt(&c, &mut i); opt(&c, &mut i); arg(&c, &mut i); arg(&c, &mut i);
                    self.note("newenv");
                }
                "newtheorem" => {
                    if c.get(i) == Some(&'*') { i += 1 }
                    let k = arg(&c, &mut i);
                    opt(&c, &mut i);
                    let t = arg(&c, &mut i);
                    opt(&c, &mut i);
                    self.theorems.insert(k, t);
                }
                _ => out.push_str(&take(&c, a, i)),
            }
        }
        for _ in 0..12 {
            if defs.is_empty() { break }
            let c: Vec<char> = out.chars().collect();
            let (mut next, mut i, mut any) = (String::new(), 0, false);
            while i < c.len() {
                if c[i] != '\\' { next.push(c[i]); i += 1; continue }
                let a = i;
                i += 1;
                let n = name(&c, &mut i);
                let Some((count, first, b)) = defs.get(&n) else { next.push_str(&take(&c, a, i)); continue };
                any = true;
                let mut args = vec![];
                if let Some(f) = first { args.push(opt(&c, &mut i).unwrap_or_else(|| f.clone())) }
                while args.len() < *count { args.push(arg(&c, &mut i)) }
                let mut b = b.clone();
                for (k, v) in args.iter().enumerate().rev() { b = b.replace(&format!("#{}", k + 1), v) }
                next.push_str(&b);
                // "\R x": the space after the command name must not glue two words together.
                if b.ends_with(|c: char| c.is_ascii_alphabetic()) && c.get(i).is_some_and(|x| x.is_ascii_alphabetic()) { next.push(' ') }
                if next.len() > MAX { return out }
            }
            out = next;
            if !any { break }
        }
        out
    }

    // ───────────── text ─────────────

    fn blocks(&mut self, s: &str) -> String {
        let mut f = Flow::default();
        self.flow(s, Fmt::default(), &mut f);
        f.done()
    }
    fn inline(&mut self, s: &str) -> String {
        let mut f = Flow::default();
        self.flow(&s.replace("\n\n", " "), Fmt::default(), &mut f);
        f.done().replace("\n\n", " ")
    }

    fn flow(&mut self, s: &str, mut fmt: Fmt, f: &mut Flow) {
        self.depth += 1;
        if self.depth > 150 {
            self.depth -= 1;
            f.cur.push(Piece::Text(s.into(), fmt));
            return;
        }
        let c: Vec<char> = s.chars().collect();
        let mut i = 0;
        let mut word = String::new();
        macro_rules! put { () => { if !word.is_empty() { f.cur.push(Piece::Text(std::mem::take(&mut word), fmt.clone())) } } }
        while i < c.len() {
            let ch = c[i];
            i += 1;
            match ch {
                '\n' => {
                    let a = i;
                    blank(&c, &mut i);
                    if c[a - 1..i].iter().filter(|x| **x == '\n').count() > 1 { put!(); f.flush() } else { word.push(' ') }
                }
                '~' => word.push('\u{a0}'),
                '{' => {
                    let e = close(&c, i, '{', '}');
                    put!();
                    self.flow(&take(&c, i, e), fmt.clone(), f);
                    i = e + 1;
                }
                '}' | '&' => {}
                '-' if c[i..].starts_with(&['-', '-']) => { word.push('—'); i += 2 }
                '-' if c.get(i) == Some(&'-') => { word.push('–'); i += 1 }
                '`' if c.get(i) == Some(&'`') => { word.push('“'); i += 1 }
                '\'' if c.get(i) == Some(&'\'') => { word.push('”'); i += 1 }
                '`' => word.push('‘'),
                '\'' => word.push('’'),
                KEEP => {
                    let e = c[i..].iter().position(|x| *x == KEEP).map_or(c.len(), |p| p + i);
                    let k = take(&c, i, e).parse::<usize>().ok().and_then(|k| self.kept.get(k).cloned());
                    i = e + 1;
                    put!();
                    match k {
                        Some((true, lang, code)) => f.block(typ::fence(&code, &lang)),
                        Some((false, _, code)) => f.cur.push(Piece::Code(if code.contains('`') { format!("#raw({})", typ::string(&code)) } else { format!("`{code}`") }, true)),
                        None => {}
                    }
                }
                '$' => {
                    let double = c.get(i) == Some(&'$');
                    if double { i += 1 }
                    let a = i;
                    while i < c.len() && c[i] != '$' { if c[i] == '\\' { i += 1 } i += 1 }
                    let m = take(&c, a, i);
                    i += if double { 2 } else { 1 };
                    put!();
                    self.formula(&m, double, f);
                }
                '\\' => {
                    let n = name(&c, &mut i);
                    if n.starts_with(|x: char| x.is_ascii_alphabetic()) && c.get(i).is_some_and(|x| *x == ' ' || *x == '\n' && c.get(i + 1) != Some(&'\n')) { i += 1 }
                    if let Some(t) = letter(&n) { if t.starts_with('\u{a0}') { word.truncate(word.trim_end_matches(' ').len()) } word.push_str(t); continue }
                    if let Some(mark) = accent_mark(&n) {
                        let a = arg(&c, &mut i);
                        let a = match a.trim() { "\\i" => "i".to_string(), "\\j" => "j".into(), x => x.to_string() };
                        let mut l = a.chars();
                        if let Some(x) = l.next() { word.push(x); word.push(mark); word.extend(l) }
                        word = compose(&word);
                        continue;
                    }
                    put!();
                    self.command(&n, &c, &mut i, &mut fmt, f);
                }
                c => word.push(c),
            }
        }
        put!();
        self.depth -= 1;
    }

    fn formula(&mut self, m: &str, display: bool, f: &mut Flow) {
        let mut m = m.to_string();
        let label = pull(&mut m, "label").into_iter().next();
        let t = self.math(&m);
        if t.trim().is_empty() { return }
        if display { f.block(format!("$ {t} ${}", self.tag(label))) } else { f.cur.push(Piece::Code(format!("${t}$"), false)) }
    }

    fn tag(&mut self, label: Option<String>) -> String {
        label.map(|l| label_name(&l)).filter(|l| self.labels.insert(l.clone())).map(|l| format!(" <{l}>")).unwrap_or_default()
    }

    fn command(&mut self, n: &str, c: &[char], i: &mut usize, fmt: &mut Fmt, f: &mut Flow) {
        let styled = |fmt: &Fmt, change: &dyn Fn(&mut Fmt)| { let mut x = fmt.clone(); change(&mut x); x };
        let star = c.get(*i) == Some(&'*');
        match n {
            "textbf" | "strong" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.bold = true), f) }
            "textit" | "emph" | "textsl" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.italic = !(n == "emph" && x.italic)), f) }
            "texttt" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.mono = true), f) }
            "underline" | "uline" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.under = true), f) }
            "sout" | "st" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.strike = true), f) }
            "textsc" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.caps = true), f) }
            "textsuperscript" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.sup = true), f) }
            "textsubscript" => { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.sub = true), f) }
            "bfseries" | "bf" => fmt.bold = true,
            "itshape" | "it" | "em" | "slshape" => fmt.italic = true,
            "ttfamily" | "tt" => fmt.mono = true,
            "scshape" | "sc" => fmt.caps = true,
            "normalfont" | "mdseries" | "upshape" | "rmfamily" => *fmt = Fmt { color: fmt.color.clone(), ..Fmt::default() },
            "textcolor" | "color" => {
                let model = opt(c, i);
                let col = colour(model.as_deref(), &arg(c, i));
                if n == "color" { fmt.color = col } else { let a = arg(c, i); self.flow(&a, styled(fmt, &|x| x.color = col.clone().or(x.color.clone())), f) }
            }
            "colorbox" | "fcolorbox" => { arg(c, i); if n == "fcolorbox" { arg(c, i); } let a = arg(c, i); self.flow(&a, fmt.clone(), f) }
            "enquote" => { let a = self.inline_arg(c, i); f.cur.push(Piece::Code(format!("\"{a}\""), false)) }
            "part" | "chapter" | "section" | "subsection" | "subsubsection" | "paragraph" | "subparagraph" | "frametitle" => {
                if star { *i += 1 }
                opt(c, i);
                let mut raw = arg(c, i);
                let inside = pull(&mut raw, "label").into_iter().next();
                let t = self.inline(&raw);
                let level = match n { "part" | "chapter" | "frametitle" => 1, "section" => 1 + self.shift, "subsection" => 2 + self.shift, "subsubsection" => 3 + self.shift, _ => 4 + self.shift };
                let label = inside.or_else(|| next_label(c, i));
                if n == "frametitle" { f.block(format!("= {t}")); return }
                if star { f.block(format!("#heading(level: {level}, numbering: none, outlined: false)[{t}]")) } else { let l = self.tag(label); f.block(format!("{} {t}{l}", "=".repeat(level))) }
            }
            "title" | "author" | "date" => { opt(c, i); let a = arg(c, i); let k = ["title", "author", "date"].iter().position(|x| *x == n).unwrap_or(0); self.title[k] = Some(a) }
            "institute" | "subtitle" | "thanks" if n != "thanks" => { opt(c, i); arg(c, i); }
            "maketitle" | "titlepage" => {
                f.flush();
                if let Some(t) = self.title[0].clone() { let t = self.inline(&t); f.out.push(format!("#title[{t}]")) }
                let by: Vec<String> = [self.title[1].clone().map(|a| a.replace(" \\and", ",").replace("\\and", ", ")), self.title[2].clone()].into_iter().flatten().map(|a| self.inline(&a)).filter(|a| !a.is_empty()).collect();
                if !by.is_empty() { f.out.push(format!("#subtitle[{}]", by.join(" \\\n"))) }
            }
            "tableofcontents" => f.block("#outline()".into()),
            "listoffigures" => f.block("#outline(title: none, target: figure.where(kind: image))".into()),
            "listoftables" => f.block("#outline(title: none, target: figure.where(kind: table))".into()),
            "footnote" | "footnotetext" | "thanks" => { opt(c, i); let a = self.inline_arg(c, i); f.cur.push(Piece::Code(format!("#footnote[{a}]"), true)) }
            "href" => {
                let u = arg(c, i).replace("\\", "");
                let a = self.inline_arg(c, i);
                f.cur.push(Piece::Code(format!("#link({})[{a}]", typ::string(&u)), true));
            }
            "url" | "nolinkurl" | "path" => { let u = arg(c, i).replace("\\", ""); f.cur.push(Piece::Code(format!("#link({})", typ::string(&u)), true)) }
            "ref" | "eqref" | "autoref" | "cref" | "Cref" | "pageref" | "nameref" | "vref" => {
                if star { *i += 1 }
                for (k, l) in arg(c, i).split(',').enumerate() {
                    if k > 0 { f.cur.push(Piece::Text(", ".into(), fmt.clone())) }
                    // Marker resolved at the end, once all labels are known.
                    f.cur.push(Piece::Code(format!("\u{E110}{}|{}\u{E111}", if n.to_lowercase().contains("cref") || n == "autoref" { "1" } else { "0" }, label_name(l)), true));
                }
            }
            "label" => { arg(c, i); }
            "cite" | "citep" | "citet" | "parencite" | "textcite" | "autocite" | "footcite" | "citeauthor" | "citeyear" | "nocite" => {
                if star { *i += 1 }
                let (a, b) = (opt(c, i), opt(c, i));
                let note = b.or(a).filter(|x| !x.trim().is_empty()).map(|x| self.inline(&x));
                let keys = arg(c, i);
                if n == "nocite" { return }
                for k in keys.split(',') {
                    let k = k.trim();
                    if self.keys.contains(k) {
                        let mut o = format!("#cite(label({})", typ::string(k));
                        if let Some(x) = &note { o += &format!(", supplement: [{x}]") }
                        if n == "citet" || n == "textcite" { o += ", form: \"prose\"" }
                        f.cur.push(Piece::Code(o + ")", true));
                    } else if let Some(p) = self.items.iter().position(|x| x == k) {
                        f.cur.push(Piece::Text(format!("[{}]", p + 1), fmt.clone()));
                    } else { self.note("cite"); f.cur.push(Piece::Text(format!("[{k}]"), fmt.clone())) }
                }
            }
            "bibliography" | "printbibliography" => {
                if n == "bibliography" { arg(c, i); } else { opt(c, i); }
                match &self.bib[..] { [] => {} [one] => f.block(format!("#bibliography({})", typ::string(one))), l => f.block(format!("#bibliography(({}))", l.iter().map(|b| typ::string(b)).collect::<Vec<_>>().join(", "))) }
            }
            "includegraphics" => {
                if star { *i += 1 }
                let o = opt(c, i).unwrap_or_default();
                let file = arg(c, i);
                match self.image(&file, &o) { Some(p) => f.cur.push(Piece::Code(format!("#box({p})"), true)), None => f.cur.push(Piece::Text(format!("[{}]", file.trim()), fmt.clone())) }
            }
            "\\" | "newline" | "linebreak" => { if star { *i += 1 } opt(c, i); f.cur.push(Piece::Break) }
            "par" => f.flush(),
            "newpage" | "clearpage" | "cleardoublepage" | "pagebreak" => { opt(c, i); f.block("#pagebreak()".into()) }
            "vspace" | "hspace" => {
                if star { *i += 1 }
                let l = arg(c, i);
                if l.contains("\\fill") { if n == "vspace" { f.block("#v(1fr)".into()) } else { f.cur.push(Piece::Code("#h(1fr)".into(), true)) } }
                else if let Some(l) = length(&l) { if n == "vspace" { f.block(format!("#v({l})")) } else { f.cur.push(Piece::Code(format!("#h({l})"), true)) } }
            }
            "hfill" => f.cur.push(Piece::Code("#h(1fr)".into(), true)),
            "vfill" => f.block("#v(1fr)".into()),
            "smallskip" | "medskip" | "bigskip" => f.block(format!("#v({})", match n { "smallskip" => "0.3em", "medskip" => "0.6em", _ => "1.2em" })),
            "hrule" => f.block("#line(length: 100%)".into()),
            "rule" => { opt(c, i); let (w, h) = (arg(c, i), arg(c, i)); if let (Some(w), Some(h)) = (length(&w), length(&h)) { f.cur.push(Piece::Code(format!("#box(rect(width: {w}, height: {h}, fill: black))"), true)) } }
            "today" => f.cur.push(Piece::Code("#datetime.today().display(\"[day].[month].[year]\")".into(), true)),
            "centering" => f.align = Some("center"),
            "raggedleft" => f.align = Some("right"),
            "ensuremath" => { let a = arg(c, i); self.formula(&a, false, f) }
            "(" | "[" => {
                let end = ['\\', if n == "(" { ')' } else { ']' }];
                let a = *i;
                while *i < c.len() && !c[*i..].starts_with(&end) { *i += 1 }
                let m = take(c, a, *i);
                *i = (*i + 2).min(c.len());
                self.formula(&m, n == "[", f);
            }
            "begin" => { let env = arg(c, i); self.environment(&env, c, i, fmt, f) }
            "end" => { arg(c, i); }
            "num" | "si" | "unit" => { opt(c, i); let a = arg(c, i); f.cur.push(Piece::Text(units(&a), fmt.clone())) }
            "SI" | "qty" => { opt(c, i); let (a, b) = (arg(c, i), arg(c, i)); f.cur.push(Piece::Text(format!("{}\u{a0}{}", a.trim(), units(&b)), fmt.clone())) }
            "caption" => { opt(c, i); let a = self.inline_arg(c, i); f.block(format!("#align(center)[{a}]")) }
            "item" => { opt(c, i); f.flush() }
            // Settings with no effect on the content.
            "noindent" | "indent" | "raggedright" | "tiny" | "scriptsize" | "footnotesize" | "small" | "normalsize" | "large" | "Large" | "LARGE" | "huge" | "Huge" | "selectfont" | "sffamily" | "sf" | "rm"
            | "phantomsection" | "appendix" | "frontmatter" | "mainmatter" | "backmatter" | "onehalfspacing" | "doublespacing" | "singlespacing" | "makeatletter" | "makeatother" | "/" | "-" | "@" | "protect" | "relax"
            | "hline" | "toprule" | "midrule" | "bottomrule" | "pause" | "allowbreak" | "nopagebreak" | "sloppy" | "FloatBarrier" | "newblock" | "leavevmode" | "unskip" | "ignorespaces" | "and" | "titlepage*" | "makeindex" | "printindex" => {}
            "pagestyle" | "thispagestyle" | "bibliographystyle" | "pagenumbering" | "vskip" | "index" | "usetikzlibrary" | "hypersetup" | "geometry" | "lstset" | "captionsetup" | "selectlanguage" | "graphicspath" | "addbibresource"
            | "input" | "usetheme" | "usecolortheme" | "hyphenation" | "markright" => { opt(c, i); arg(c, i); }
            "setlength" | "addtolength" | "setcounter" | "addtocounter" | "markboth" | "newcounter*" | "fontsize" | "setstretch*" => { arg(c, i); arg(c, i); }
            "setstretch" | "linespread" | "newcounter" | "stepcounter" | "refstepcounter" => { arg(c, i); }
            "addcontentsline" | "definecolor" => { arg(c, i); arg(c, i); arg(c, i); }
            "parbox" | "raisebox" | "resizebox" | "scalebox" | "makebox" | "framebox" => {
                opt(c, i);
                let count = match n { "parbox" | "raisebox" | "scalebox" => 1, "resizebox" => 2, _ => 0 };
                for _ in 0..count { arg(c, i); }
                opt(c, i);
                let a = arg(c, i);
                self.flow(&a, fmt.clone(), f);
            }
            "mbox" | "text" | "textrm" | "textsf" | "textnormal" | "hbox" | "fbox" | "textmd" | "textup" | "foreignlanguage" | "alert" | "only" | "uncover" | "visible" => { if n == "foreignlanguage" { arg(c, i); } let a = arg(c, i); self.flow(&a, fmt.clone(), f) }
            n if n.starts_with(|x: char| x.is_ascii_alphabetic()) => {
                // Math symbol written in the text ("\rightarrow" outside $).
                if let Some(s) = symbol(n) { f.cur.push(Piece::Code(format!("${s}$"), false)); return }
                // "\R" defined as "\mathbb{R}", written without $: a formula all the same.
                if matches!(n, "mathbb" | "mathbf" | "mathcal" | "mathrm" | "mathfrak" | "mathscr" | "mathsf" | "mathit" | "frac" | "sqrt") {
                    let mut src = format!("\\{n}");
                    for _ in 0..if n == "frac" { 2 } else { 1 } { src += &format!("{{{}}}", arg(c, i)); }
                    return self.formula(&src, false, f);
                }
                self.note(&format!("cmd:\\{n}"));
                while let Some(_o) = opt(c, i) {}
            }
            _ => {}
        }
    }

    fn inline_arg(&mut self, c: &[char], i: &mut usize) -> String {
        let a = arg(c, i);
        self.inline(&a)
    }

    fn image(&mut self, file: &str, o: &str) -> Option<String> {
        let f = file.trim().trim_matches('"').to_string();
        let Some((n, b)) = self.file(&f, &["", "pdf", "png", "jpg", "jpeg", "svg", "PNG", "JPG"]) else { self.note(&format!("missing:{f}")); return None };
        let Some(p) = self.pics.add(&n, b, [0.0; 4]) else { return None };
        let mut args = typ::string(&p);
        for part in o.split(',') {
            let Some((k, v)) = part.split_once('=') else { continue };
            match (k.trim(), length(v)) {
                (k @ ("width" | "height"), Some(l)) => args += &format!(", {k}: {l}"),
                ("scale", _) => if let Ok(s) = v.trim().parse::<f64>() { args += &format!(", width: {}%", typ::num((s * 60.0).min(100.0))) },
                _ => {}
            }
        }
        Some(format!("image({args})"))
    }

    // ───────────── environments ─────────────

    fn environment(&mut self, env: &str, c: &[char], i: &mut usize, fmt: &Fmt, f: &mut Flow) {
        let bare = env.trim_end_matches('*');
        let raw_body = body(c, i, env);
        let r: Vec<char> = raw_body.chars().collect();
        let mut k = 0;
        let nested = |s: &mut Self, t: &str, f: &mut Flow, align| {
            f.flush();
            let mut x = Flow { align, ..Default::default() };
            s.flow(t, fmt.clone(), &mut x);
            x.done()
        };
        match bare {
            "document" | "sloppypar" | "singlespace" | "onehalfspace" | "small" | "footnotesize" | "landscape" | "subequations" | "columns" | "block" | "titlepage" | "spacing" | "adjustbox" | "threeparttable" => {
                opt(&r, &mut k);
                let head = if ["block", "spacing", "adjustbox"].contains(&bare) { arg(&r, &mut k) } else { String::new() };
                if bare == "block" && !head.trim().is_empty() { let h = self.inline(&head); f.block(format!("*{h}*")) }
                let b = nested(self, &take(&r, k, r.len()), f, None);
                f.block(b);
            }
            "minipage" | "column" => { opt(&r, &mut k); opt(&r, &mut k); arg(&r, &mut k); let b = nested(self, &take(&r, k, r.len()), f, None); f.block(b) }
            "center" | "flushleft" | "flushright" => { let b = nested(self, &raw_body, f, match bare { "center" => Some("center"), "flushright" => Some("right"), _ => None }); f.block(b) }
            "quote" | "quotation" | "verse" => { let b = self.blocks(&raw_body); f.block(format!("#quote(block: true){}", typ::content(&b))) }
            "abstract" => { let b = self.blocks(&raw_body); f.block(format!("#block(inset: (x: 2em)){}", typ::content(&b))) }
            "multicols" => { let n = arg(&r, &mut k); let b = self.blocks(&take(&r, k, r.len())); f.block(format!("#columns({}){}", n.trim().parse::<usize>().unwrap_or(2).clamp(1, 6), typ::content(&b))) }
            "itemize" | "enumerate" | "description" | "compactitem" | "compactenum" => { let o = opt(&r, &mut k); let l = self.list(bare, o.as_deref(), &take(&r, k, r.len())); f.block(l) }
            "figure" | "table" | "wrapfigure" | "subfigure" | "wraptable" | "SCfigure" => {
                opt(&r, &mut k);
                if bare.starts_with("wrap") || bare == "subfigure" { opt(&r, &mut k); arg(&r, &mut k); if bare.starts_with("wrap") { arg(&r, &mut k); } }
                let s = self.figure(&take(&r, k, r.len()));
                f.block(s);
            }
            "tabular" | "tabularx" | "tabulary" | "longtable" | "tabu" | "tblr" => {
                let (mut b, mut s) = (raw_body.clone(), String::new());
                if bare == "longtable" { // its caption is inside
                    let cap = pull(&mut b, "caption").into_iter().next();
                    let lab = pull(&mut b, "label").into_iter().next();
                    if let Some(cap) = cap { let t = self.table(bare, env, &b); s = self.wrap(&t, Some(cap), lab) }
                }
                if s.is_empty() { s = self.table(bare, env, &b) }
                f.block(s);
            }
            "equation" | "displaymath" | "math" | "align" | "gather" | "multline" | "eqnarray" | "flalign" | "alignat" | "dmath" => {
                let mut m = if bare == "alignat" { arg(&r, &mut k); take(&r, k, r.len()) } else { raw_body.clone() };
                let label = pull(&mut m, "label");
                if label.len() > 1 { self.note("labels") }
                for l in label.iter().skip(1) { let l = label_name(l); self.kept.push((false, "alias".into(), format!("{l}|{}", label_name(&label[0])))) }
                let t = self.math(&m);
                let numbered = !env.ends_with('*') && !["displaymath", "math"].contains(&bare);
                let tag = if numbered { self.tag(label.into_iter().next()) } else { String::new() };
                f.block(if numbered { format!("$ {t} ${tag}") } else { format!("#math.equation(block: true, numbering: none, $ {t} $)") });
            }
            "thebibliography" => {
                arg(&r, &mut k);
                let mut l = vec![];
                for part in split(&take(&r, k, r.len()), |c| if c.starts_with(&['\\', 'b', 'i', 'b', 'i', 't', 'e', 'm']) { 8 } else { 0 }).into_iter().skip(1) {
                    let p: Vec<char> = part.chars().collect();
                    let mut j = 0;
                    opt(&p, &mut j);
                    arg(&p, &mut j);
                    l.push(format!("+ {}", typ::indent(&self.inline(&take(&p, j, p.len())), 2).trim_start()));
                }
                f.block(format!("#[\n  #set enum(numbering: \"[1]\")\n{}\n]", typ::indent(&l.join("\n"), 2)));
            }
            "frame" => {
                opt(&r, &mut k);
                let mut j = k;
                blank(&r, &mut j);
                let t = if r.get(j) == Some(&'{') { let t = arg(&r, &mut k); self.inline(&t) } else { String::new() };
                f.block("#pagebreak(weak: true)".into());
                if !t.is_empty() { f.block(format!("= {t}")) }
                let b = self.blocks(&take(&r, k, r.len()));
                f.block(b);
            }
            "proof" => { opt(&r, &mut k); let b = self.blocks(&take(&r, k, r.len())); f.block(format!("_{}._ {b} #h(1fr) $qed$", self.word(["Démonstration", "Proof", "Beweis"]))) }
            _ if self.theorems.contains_key(env) || self.theorems.contains_key(bare) => {
                let t = self.theorems.get(env).or_else(|| self.theorems.get(bare)).cloned().unwrap_or_default();
                let o = opt(&r, &mut k).map(|o| format!(" ({})", self.inline(&o))).unwrap_or_default();
                let (t, b) = (self.inline(&t), self.blocks(&take(&r, k, r.len())));
                f.block(format!("#block(width: 100%, inset: (left: 0.8em), stroke: (left: 1.5pt + luma(180)))[\n  *{t}{o}.* {}\n]", typ::indent(&b, 2).trim_start()));
            }
            "tikzpicture" | "pspicture" | "circuitikz" | "axis" | "forest" | "algorithm" | "algorithmic" | "algorithm2e" => {
                self.note(&format!("env:{bare}"));
                f.block(typ::fence(&format!("\\begin{{{env}}}{raw_body}\\end{{{env}}}"), "tex"));
            }
            _ => {
                self.note(&format!("env:{bare}"));
                opt(&r, &mut k);
                let b = nested(self, &take(&r, k, r.len()), f, None);
                f.block(b);
            }
        }
    }

    fn word<'a>(&self, w: [&'a str; 3]) -> &'a str { w[LANG.with(|l| l.get())] }

    fn list(&mut self, kind: &str, o: Option<&str>, s: &str) -> String {
        let mut out = vec![];
        let mut start = "+".to_string();
        for part in split(s, |c| if c.starts_with(&['\\', 'i', 't', 'e', 'm']) && !c.get(5).is_some_and(|x| x.is_ascii_alphabetic()) { 5 } else { 0 }).into_iter().skip(1) {
            let p: Vec<char> = part.chars().collect();
            let mut k = 0;
            let own = opt(&p, &mut k).map(|x| self.inline(&x));
            let b = self.blocks(&take(&p, k, p.len()));
            // A list inside an item follows its text without an empty line.
            let b = b.replace("\n\n- ", "\n- ").replace("\n\n+ ", "\n+ ");
            let (sign, b) = match (kind, own) {
                ("description", o) => (format!("/ {}:", o.unwrap_or_default().replace(':', "\\:")), b),
                ("itemize" | "compactitem", Some(o)) => ("-".into(), format!("{o} {b}")),
                ("itemize" | "compactitem", None) => ("-".into(), typ::line_start(&b)),
                (_, _) => (std::mem::replace(&mut start, "+".into()), typ::line_start(&b)),
            };
            out.push(format!("{sign} {}", typ::indent(&b, 2).trim_start()));
        }
        let s = out.join("\n");
        // "label=(\alph*)" or "[a)]".
        let shape = o.filter(|_| kind.contains("enum")).and_then(|o| {
            let o = o.split(',').find_map(|p| p.trim().strip_prefix("label=")).unwrap_or(if o.contains('=') { "" } else { o });
            let o = o.replace("\\alph*", "a").replace("\\Alph*", "A").replace("\\roman*", "i").replace("\\Roman*", "I").replace("\\arabic*", "1").replace(['{', '}'], "");
            (o.chars().filter(|c| c.is_ascii_alphanumeric()).count() == 1 && !o.contains('\\')).then_some(o)
        });
        match shape { Some(p) => format!("#[\n  #set enum(numbering: {})\n{}\n]", typ::string(&p), typ::indent(&s, 2)), None => s }
    }

    fn figure(&mut self, s: &str) -> String {
        let mut s = s.to_string();
        // Subfigures: each with its caption, side by side.
        let subs = split(&s, |c| if c.starts_with(&"\\begin{subfigure}".chars().collect::<Vec<_>>()) { 17 } else { 0 });
        if subs.len() > 1 {
            let (mut parts, mut rest) = (vec![], subs[0].clone());
            let c: Vec<char> = s.chars().collect();
            let mut i = 0;
            rest.clear();
            while i < c.len() {
                if c[i..].starts_with(&"\\begin{subfigure}".chars().collect::<Vec<_>>()) {
                    i += 17;
                    let b = body(&c, &mut i, "subfigure");
                    let r: Vec<char> = b.chars().collect();
                    let mut k = 0;
                    opt(&r, &mut k);
                    arg(&r, &mut k);
                    let one = self.figure(&take(&r, k, r.len()));
                    parts.push(typ::content(&one));
                } else { rest.push(c[i]); i += 1 }
            }
            let cap = pull(&mut rest, "caption").into_iter().next();
            let lab = pull(&mut rest, "label").into_iter().next();
            let g = format!("#grid(\n  columns: {}, gutter: 1em,\n{},\n)", parts.len().min(3), typ::indent(&parts.join(",\n"), 2));
            return self.wrap(&g, cap, lab);
        }
        let cap = pull(&mut s, "caption").into_iter().next();
        let lab = pull(&mut s, "label").into_iter().next();
        let b = self.blocks(&s.replace("\\centering", ""));
        self.wrap(&b, cap, lab)
    }

    fn wrap(&mut self, b: &str, cap: Option<String>, lab: Option<String>) -> String {
        let b = b.trim();
        // A single image or table: placed directly in the figure.
        let inner = match b.strip_prefix("#box(").and_then(|x| x.strip_suffix(')')) {
            Some(x) if x.starts_with("image(") && !x.contains('\n') && x.matches("image(").count() == 1 => x.to_string(),
            _ if (b.starts_with("#table(") || b.starts_with("#grid(")) && b.ends_with(')') && !b.contains("\n\n#") => b[1..].to_string(),
            _ => typ::content(b),
        };
        let Some(cap) = cap else { return if inner.starts_with("image(") { format!("#align(center, {inner})") } else { b.to_string() } };
        let cap = self.inline(&cap);
        let tag = self.tag(lab);
        format!("#figure(\n{},\n  caption: [{cap}],\n){tag}", typ::indent(&inner, 2))
    }

    fn table(&mut self, bare: &str, env: &str, s: &str) -> String {
        let r: Vec<char> = s.chars().collect();
        let mut k = 0;
        if ["tabularx", "tabulary"].contains(&bare) || env == "tabular*" { arg(&r, &mut k); }
        opt(&r, &mut k);
        let spec = arg(&r, &mut k);
        let (cols, lines) = columns(&spec);
        let mut t = Table { widths: vec![0.0; cols.len().max(1)], ..Default::default() };
        let (mut ruled, mut book) = (lines, false);
        let mut busy: HashMap<usize, usize> = HashMap::new(); // column → rows still taken by a tall cell
        for line in rows(&take(&r, k, r.len())) {
            let mut l = line.trim_start().to_string();
            if l.starts_with('[') { if let Some(e) = l.find(']') { l = l[e + 1..].to_string() } }
            let mut rule = false;
            for x in ["\\toprule", "\\midrule", "\\bottomrule", "\\hline", "\\endfirsthead", "\\endhead", "\\endfoot", "\\endlastfoot"] {
                if l.contains(x) { rule |= !x.starts_with("\\end"); book |= x == "\\toprule"; ruled |= x == "\\hline"; l = l.replace(x, "") }
            }
            if l.contains("\\cline") || l.contains("\\cmidrule") { pull(&mut l, "cline"); l = l.replace("\\cmidrule(lr)", "\\cmidrule").replace("\\cmidrule(l)", "\\cmidrule").replace("\\cmidrule(r)", "\\cmidrule"); pull(&mut l, "cmidrule"); }
            if rule && t.rows.len() == 1 && t.header == 0 { t.header = 1 }
            if l.trim().is_empty() { continue }
            let (mut row, mut col) = (vec![], 0);
            for cell in cells(&l) {
                let (mut span, mut tall, mut align, mut text) = (1, 1, cols.get(col).copied().flatten(), cell.trim().to_string());
                for _ in 0..2 {
                    let c: Vec<char> = text.trim().chars().collect();
                    let mut i = 1;
                    if c.first() != Some(&'\\') { break }
                    match name(&c, &mut i).as_str() {
                        "multicolumn" => { span = arg(&c, &mut i).trim().parse().unwrap_or(1).clamp(1, 100); align = columns(&arg(&c, &mut i)).0.first().copied().flatten(); text = arg(&c, &mut i) }
                        "multirow" => { opt(&c, &mut i); tall = arg(&c, &mut i).trim().parse().unwrap_or(1).clamp(1, 500); opt(&c, &mut i); arg(&c, &mut i); text = arg(&c, &mut i) }
                        _ => break,
                    }
                }
                if let Some(n) = busy.get_mut(&col).filter(|n| **n > 0) { *n -= 1; col += span; continue }
                if tall > 1 { for x in col..col + span { busy.insert(x, tall - 1); } }
                let b = self.blocks(&text);
                row.push(Cell { body: b, cols: span, rows: tall, fill: None, align: align.map(str::to_string), stroke: None });
                col += span;
            }
            if col > t.widths.len() { t.widths.resize(col, 0.0) }
            t.rows.push(row);
        }
        // A tall cell does not go past the end of the table.
        let n = t.rows.len();
        for (y, r) in t.rows.iter_mut().enumerate() { for c in r { c.rows = c.rows.min(n - y) } }
        t.borders = ruled && !book;
        let s = typ::table(&t);
        if book { s.replacen("  stroke: none,\n", "  stroke: (_, y) => if y == 0 { (top: 1pt, bottom: 0.5pt) },\n", 1).trim_end_matches(')').to_string() + "  table.hline(stroke: 1pt),\n)" } else { s }
    }

    // ───────────── formulas ─────────────

    fn math(&mut self, s: &str) -> String {
        let mut s = s.to_string();
        for x in ["tag", "label", "vspace"] { pull(&mut s, x); }
        math::done(&self.seq(&s))
    }

    fn seq(&mut self, s: &str) -> String {
        self.depth += 1;
        if self.depth > 200 { self.depth -= 1; return String::new() }
        let c: Vec<char> = s.chars().collect();
        let mut out: Vec<String> = vec![];
        let mut i = 0;
        while i < c.len() {
            match c[i] {
                x if x.is_whitespace() => i += 1,
                '}' => i += 1,
                '&' => { out.push("&".into()); i += 1 }
                '~' => { out.push("space".into()); i += 1 }
                '\'' => {
                    let n = c[i..].iter().take_while(|x| **x == '\'').count();
                    i += n;
                    let p = "'".repeat(n);
                    match out.last_mut() { Some(l) => l.push_str(&p), None => out.push(format!("\"\"{p}")) }
                }
                '^' | '_' => {
                    let sign = c[i];
                    i += 1;
                    let a = arg(&c, &mut i);
                    let a = self.seq(&a);
                    let s = math::script(sign, &a);
                    match out.last_mut() { Some(l) if !["&", "\\"].contains(&l.as_str()) => { let b = l.clone(); *l = format!("{b}{s}") } _ => out.push(format!("\"\"{s}")) }
                }
                '{' => {
                    let a = arg(&c, &mut i);
                    let g = self.seq(&a);
                    // A group followed by an exponent applies as a whole.
                    let mut j = i;
                    blank(&c, &mut j);
                    let g = math::row(&g);
                    if matches!(c.get(j), Some('^' | '_')) && g.contains(' ') { out.push(format!("lr({g})")) } else if !g.is_empty() { out.push(g) } else { out.push("\"\"".into()) }
                }
                '\\' => {
                    i += 1;
                    let n = name(&c, &mut i);
                    let t = self.math_command(&n, &c, &mut i);
                    if !t.is_empty() { out.push(t) }
                }
                x if x.is_ascii_digit() => {
                    let a = i;
                    while i < c.len() && (c[i].is_ascii_digit() || c[i] == '.' && c.get(i + 1).is_some_and(|x| x.is_ascii_digit())) { i += 1 }
                    out.push(math::chars(&take(&c, a, i), false));
                }
                '.' if c[i..].starts_with(&['.', '.', '.']) => { out.push("dots".into()); i += 3 }
                x => { out.push(math::chars(&x.to_string(), false)); i += 1 }
            }
        }
        self.depth -= 1;
        out.join(" ")
    }

    fn math_command(&mut self, n: &str, c: &[char], i: &mut usize) -> String {
        if let Some(s) = symbol(n) { return s.into() }
        macro_rules! one { () => {{ let a = arg(c, i); math::arg(&self.seq(&a)) }} }
        match n {
            "frac" | "dfrac" | "tfrac" | "cfrac" => { let (a, b) = (one!(), one!()); format!("frac({a}, {b})") }
            "binom" | "dbinom" | "tbinom" => { let (a, b) = (one!(), one!()); format!("binom({a}, {b})") }
            "sqrt" => match opt(c, i) { Some(d) => { let d = self.seq(&d); let a = arg(c, i); format!("root({}, {})", math::arg(&d), math::arg(&self.seq(&a))) } None => { let a = arg(c, i); format!("sqrt({})", math::arg(&self.seq(&a))) } },
            "hat" | "widehat" | "bar" | "tilde" | "widetilde" | "vec" | "dot" | "ddot" | "dddot" | "acute" | "grave" | "check" | "breve" | "mathring" | "overrightarrow" => {
                let a = one!();
                let k = match n { "hat" | "widehat" => "hat", "bar" => "macron", "tilde" | "widetilde" => "tilde", "vec" | "overrightarrow" => "arrow", "dot" => "dot", "ddot" => "dot.double", "dddot" => "dot.triple", "check" => "caron", "mathring" => "circle", x => x };
                format!("{k}({a})")
            }
            "overline" | "underline" => format!("{n}({})", one!()),
            "overbrace" | "underbrace" => {
                let a = one!();
                let (mut j, sign) = (*i, if n == "overbrace" { '^' } else { '_' });
                blank(c, &mut j);
                if c.get(j) == Some(&sign) { *i = j + 1; let l = arg(c, i); format!("{n}({a}, {})", math::arg(&self.seq(&l))) } else { format!("{n}({a})") }
            }
            "mathbf" | "boldsymbol" | "bm" | "pmb" | "mathbb" | "mathcal" | "mathscr" | "mathfrak" | "mathsf" | "mathtt" | "mathit" => {
                let a = one!();
                match n { "mathbf" => format!("bold(upright({a}))"), "boldsymbol" | "bm" | "pmb" => format!("bold({a})"), "mathbb" => format!("bb({a})"), "mathcal" => format!("cal({a})"), "mathscr" => format!("scr({a})"), "mathfrak" => format!("frak({a})"), "mathsf" => format!("sans({a})"), "mathtt" => format!("mono({a})"), _ => format!("italic({a})") }
            }
            "mathrm" | "operatorname" | "mathop" | "rm" => {
                let star = c.get(*i) == Some(&'*');
                if star { *i += 1 }
                if n == "rm" { return String::new() }
                let a = arg(c, i);
                let a = a.replace("\\,", " ").replace("\\;", " ").replace('~', " ");
                if a.contains(['\\', '$', '^', '_', '{']) { return format!("upright({})", math::arg(&self.seq(&a))) }
                let t = a.trim();
                if n == "mathrm" { return math::chars(t, true) }
                format!("op({}{})", typ::string(t), if star { ", limits: #true" } else { "" })
            }
            "text" | "textrm" | "textnormal" | "mbox" | "hbox" | "textit" | "textbf" | "textsf" | "texttt" | "intertext" => {
                let a = arg(c, i);
                if a.contains(['\\', '$']) { format!("#[{}]", self.inline(&a)) } else { typ::string(&a.replace('~', "\u{a0}")) }
            }
            "left" | "right" | "middle" | "big" | "Big" | "bigg" | "Bigg" | "bigl" | "bigr" | "Bigl" | "Bigr" | "biggl" | "biggr" | "Biggl" | "Biggr" | "bigm" => {
                let sign = delim(&arg(c, i));
                if n != "left" { return math::chars(&sign, false) }
                // Up to the matching \right.
                let (a, mut deep) = (*i, 1);
                while *i < c.len() {
                    if c[*i] == '\\' {
                        let at = *i;
                        *i += 1;
                        match name(c, i).as_str() { "left" => deep += 1, "right" => { deep -= 1; if deep == 0 {
                            let inner = take(c, a, at);
                            let shut = delim(&arg(c, i));
                            let inner = self.seq(&inner);
                            return math::delimited(&sign, &shut, &inner);
                        } } _ => {} }
                    } else { *i += 1 }
                }
                let inner = self.seq(&take(c, a, c.len()));
                format!("{} {inner}", math::chars(&sign, false))
            }
            "overset" | "stackrel" | "underset" => { let (a, b) = (one!(), one!()); format!("limits({b}){}", math::script(if n == "underset" { '_' } else { '^' }, &a)) }
            "substack" => { let a = arg(c, i); rows(&a).iter().map(|r| self.seq(r)).collect::<Vec<_>>().join(" \\ ") }
            "xrightarrow" | "xleftarrow" => { opt(c, i); let a = one!(); format!("limits({})^({a})", if n == "xrightarrow" { "arrow.r.long" } else { "arrow.l.long" }) }
            "not" => { let a = arg(c, i); match a.trim() { "=" => "eq.not".into(), "\\in" => "in.not".into(), "\\subset" => "subset.not".into(), "\\equiv" => "equiv.not".into(), "\\exists" => "exists.not".into(), a => format!("cancel({})", math::arg(&self.seq(a))) } }
            "cancel" | "bcancel" => format!("cancel({})", one!()),
            "boxed" | "fbox" => { let a = arg(c, i); format!("#box(stroke: 0.5pt, inset: 4pt, ${}$)", math::done(&self.seq(&a))) }
            "phantom" | "hphantom" | "vphantom" => { let a = arg(c, i); format!("#hide(${}$)", math::done(&self.seq(&a))) }
            "pmod" => format!("(mod {})", one!()),
            "bmod" | "mod" => "mod".into(),
            "SI" | "qty" => { let (a, b) = (arg(c, i), arg(c, i)); format!("{} space {}", math::chars(&a, false), typ::string(&units(&b))) }
            "num" => { let a = arg(c, i); math::chars(&a, false) }
            "si" | "unit" => { let a = arg(c, i); typ::string(&units(&a)) }
            "textcolor" | "color" => { opt(c, i); arg(c, i); String::new() }
            "limits" | "nolimits" | "displaystyle" | "textstyle" | "scriptstyle" | "nonumber" | "notag" | "hline" | "mathstrut" | "allowbreak" | "label" | "ensuremath" | "mathrel" | "mathbin" | "mathord" | "!" | "/" | "relax" | "centering" => { if n == "label" { arg(c, i); } String::new() }
            "\\" | "cr" => { if c.get(*i) == Some(&'*') { *i += 1 } opt(c, i); "\\\n ".into() }
            "," | ":" | ">" | "thinspace" => "thin".into(),
            ";" => "med".into(),
            " " => "space".into(),
            "quad" => "quad".into(),
            "qquad" => "wide".into(),
            "hspace" => { let a = arg(c, i); length(&a).filter(|l| !l.ends_with('%')).map(|l| format!("#h({l})")).unwrap_or_default() }
            "#" | "$" | "%" | "&" | "_" => if n == "%" { "%".into() } else { format!("\\{n}") },
            "{" => math::chars("{", false),
            "}" => math::chars("}", false),
            "|" => "‖".into(),
            "begin" => {
                let env = arg(c, i);
                let b = body(c, i, &env);
                let bare = env.trim_end_matches('*');
                let r: Vec<char> = b.chars().collect();
                let mut k = 0;
                let grid = |s: &mut Self, t: &str| -> Vec<Vec<String>> {
                    rows(&t.replace("\\hline", "")).iter().filter(|r| !r.trim().is_empty()).map(|r| cells(r).iter().map(|x| { let v = s.seq(x); let v = math::arg(&v); if v == "\"\"" { String::new() } else { v } }).collect()).collect()
                };
                match bare {
                    "matrix" | "pmatrix" | "bmatrix" | "Bmatrix" | "vmatrix" | "Vmatrix" | "smallmatrix" | "array" => {
                        if bare == "array" { opt(&r, &mut k); arg(&r, &mut k); }
                        let d = match bare { "pmatrix" => "\"(\"", "bmatrix" => "\"[\"", "Bmatrix" => "\"{\"", "vmatrix" => "\"|\"", "Vmatrix" => "\"‖\"", _ => "#none" };
                        let g = grid(self, &take(&r, k, r.len()));
                        format!("mat(delim: {d}, {})", g.iter().map(|r| r.join(", ")).collect::<Vec<_>>().join("; "))
                    }
                    "cases" | "dcases" => {
                        let g = grid(self, &b);
                        format!("cases({})", g.iter().map(|r| r.join(" & ")).collect::<Vec<_>>().join(", "))
                    }
                    "aligned" | "split" | "gathered" | "alignedat" | "align" | "gather" => { if bare == "alignedat" { arg(&r, &mut k); } else { opt(&r, &mut k); } self.seq(&take(&r, k, r.len())) }
                    _ => { self.note(&format!("env:{bare}")); self.seq(&b) }
                }
            }
            "end" => { arg(c, i); String::new() }
            n if n.starts_with(|x: char| x.is_ascii_alphabetic()) => { self.note(&format!("cmd:\\{n}")); typ::string(n) }
            _ => String::new(),
        }
    }
}


fn next_label(c: &[char], i: &mut usize) -> Option<String> {
    let mut k = *i;
    blank(c, &mut k);
    let tag = ['\\', 'l', 'a', 'b', 'e', 'l', '{'];
    if !c[k.min(c.len())..].starts_with(&tag) { return None }
    k += 6;
    let l = arg(c, &mut k);
    *i = k;
    Some(l)
}

/// Table columns: alignments, and vertical rules or not.
fn columns(spec: &str) -> (Vec<Option<&'static str>>, bool) {
    let c: Vec<char> = spec.chars().collect();
    let (mut out, mut lines, mut i) = (vec![], false, 0);
    while i < c.len() {
        let ch = c[i];
        i += 1;
        match ch {
            'l' | 'L' | 'X' | 'J' => out.push(None),
            'c' | 'C' => out.push(Some("center")),
            'r' | 'R' | 'S' => out.push(Some("right")),
            'p' | 'm' | 'b' | 'w' => { arg(&c, &mut i); out.push(None) }
            '|' => lines = true,
            '@' | '!' | '>' | '<' => { arg(&c, &mut i); }
            '*' => {
                let n = arg(&c, &mut i).trim().parse::<usize>().unwrap_or(1).min(100);
                let (l, v) = columns(&arg(&c, &mut i));
                lines |= v;
                for _ in 0..n { out.extend(l.iter().copied()) }
            }
            _ => {}
        }
    }
    (out, lines)
}

fn delim(s: &str) -> String {
    match s.trim() {
        "." => "", "\\{" | "\\lbrace" => "{", "\\}" | "\\rbrace" => "}", "\\|" | "\\Vert" | "\\lVert" | "\\rVert" => "‖", "\\vert" | "\\lvert" | "\\rvert" => "|", "\\langle" | "<" => "⟨", "\\rangle" | ">" => "⟩",
        "\\lfloor" => "⌊", "\\rfloor" => "⌋", "\\lceil" => "⌈", "\\rceil" => "⌉", "\\lbrack" => "[", "\\rbrack" => "]", s => return s.to_string(),
    }.to_string()
}

fn colour(model: Option<&str>, v: &str) -> Option<String> {
    let n: Vec<f64> = v.split(',').filter_map(|x| x.trim().parse().ok()).collect();
    let hex3 = |r: f64, g: f64, b: f64| Some(format!("{:02x}{:02x}{:02x}", r.clamp(0.0, 255.0) as u8, g.clamp(0.0, 255.0) as u8, b.clamp(0.0, 255.0) as u8));
    match (model, &n[..]) {
        (Some("HTML"), _) => return super::office::hex(v.trim()),
        (Some("RGB"), [r, g, b]) => return hex3(*r, *g, *b),
        (Some("rgb"), [r, g, b]) => return hex3(r * 255.0, g * 255.0, b * 255.0),
        (Some("gray"), [g]) => return hex3(g * 255.0, g * 255.0, g * 255.0),
        _ => {}
    }
    Some(match v.split('!').next()?.trim() { "red" => "e00000", "blue" => "0000e0", "green" => "008000", "gray" | "darkgray" => "808080", "orange" => "e67700", "purple" | "violet" => "800080", "brown" => "8b4513", "teal" => "008080", "cyan" => "00a0c0", "magenta" => "c000c0", "olive" => "808000", "yellow" => "c0a000", _ => return None }.into())
}

fn units(s: &str) -> String {
    let mut out = String::new();
    let c: Vec<char> = s.chars().collect();
    let (mut i, mut per) = (0, false);
    while i < c.len() {
        if c[i] != '\\' { if c[i] == '.' && !c.get(i + 1).is_some_and(|x| x.is_ascii_digit()) { out.push('·') } else if !"{}~".contains(c[i]) { out.push(c[i]) } i += 1; continue }
        i += 1;
        let n = name(&c, &mut i);
        let u = match n.as_str() {
            "per" => { per = true; continue }
            "squared" => { out.push('²'); continue }
            "cubed" => { out.push('³'); continue }
            "square" => "²", "kilo" => "k", "mega" => "M", "giga" => "G", "milli" => "m", "micro" => "µ", "nano" => "n", "centi" => "c", "deci" => "d", "hecto" => "h", "metre" | "meter" => "m", "gram" => "g", "kilogram" => "kg",
            "second" => "s", "minute" => "min", "hour" => "h", "newton" => "N", "joule" => "J", "watt" => "W", "volt" => "V", "ampere" => "A", "ohm" => "Ω", "hertz" => "Hz", "pascal" => "Pa", "bar" => "bar", "kelvin" => "K", "celsius" | "degreeCelsius" => "°C",
            "degree" => "°", "mole" => "mol", "litre" | "liter" => "L", "percent" => "%", "farad" => "F", "henry" => "H", "tesla" => "T", "candela" => "cd", "km" => "km", "m" => "m", "s" => "s", "kg" => "kg", other => { out.push_str(other); continue }
        };
        if per { out.push('/'); per = false } else if out.ends_with(|c: char| c.is_alphabetic()) && ["m", "s", "g", "N", "V", "A"].contains(&u) && !out.ends_with(['k', 'M', 'G', 'µ', 'n', 'c', 'd', 'h']) && !out.ends_with('m') { out.push('·') }
        out.push_str(u);
    }
    out
}

/// Commands that are just a letter or a sign.
fn letter(n: &str) -> Option<&'static str> {
    Some(match n {
        "%" => "%", "&" => "&", "#" => "#", "$" => "$", "_" => "_", "{" => "{", "}" => "}", " " => " ", "," | "thinspace" => "\u{202f}", ";" | ":" | ">" => "\u{a0}", "quad" => "\u{2003}", "qquad" => "\u{2003}\u{2003}",
        "ss" => "ß", "oe" => "œ", "OE" => "Œ", "ae" => "æ", "AE" => "Æ", "o" => "ø", "O" => "Ø", "aa" => "å", "AA" => "Å", "l" => "ł", "L" => "Ł", "i" => "ı",
        "ldots" | "dots" | "textellipsis" => "…", "LaTeX" => "LaTeX", "TeX" => "TeX", "LaTeXe" => "LaTeX 2ε", "og" | "guillemotleft" => "«\u{a0}", "fg" | "guillemotright" => "\u{a0}»", "S" => "§", "P" => "¶", "copyright" | "textcopyright" => "©", "textregistered" => "®", "texttrademark" => "™",
        "euro" | "EUR" | "texteuro" => "€", "pounds" => "£", "textdegree" | "degres" => "°", "textbackslash" => "\\", "textasciitilde" => "~", "textasciicircum" => "^", "textbar" => "|", "textless" => "<", "textgreater" => ">", "textendash" => "–", "textemdash" => "—",
        "textquoteright" => "’", "textquoteleft" => "‘", "textquotedblleft" => "“", "textquotedblright" => "”", "textbullet" => "•", "no" | "No" => "n°", "slash" => "/", "textmu" => "µ", "ier" => "er", "ieme" => "e", _ => return None,
    })
}

fn accent_mark(n: &str) -> Option<char> {
    Some(match n { "'" => '\u{301}', "`" => '\u{300}', "^" => '\u{302}', "\"" => '\u{308}', "~" => '\u{303}', "=" => '\u{304}', "." => '\u{307}', "c" => '\u{327}', "v" => '\u{30C}', "u" => '\u{306}', "H" => '\u{30B}', "r" => '\u{30A}', "k" => '\u{328}', _ => return None })
}

/// Letter and accent merged, when a single character exists.
pub(super) fn compose(s: &str) -> String {
    const PAIRS: &str = "éaéèàùâêîôûëïüöäçñãõáíóúýìòÉÈÀÙÂÊÎÔÛËÏÜÖÄÇÑÃÕÁÍÓÚÝčšžřěňČŠŽåÅőűğăāēīōūżŻąęĄĘşŞţ";
    let mut out = s.to_string();
    for p in PAIRS.chars() {
        if let Some((l, m)) = decompose(p) { let two: String = [l, m].iter().collect(); if out.contains(&two) { out = out.replace(&two, &p.to_string()) } }
    }
    out
}
fn decompose(p: char) -> Option<(char, char)> {
    const T: [(&str, char); 13] = [
        ("éeáaíióoúuýyÉEÁAÍIÓOÚUÝY", '\u{301}'), ("èeàaùuìiòoÈEÀAÙU", '\u{300}'), ("âaêeîiôoûuÂAÊEÎIÔOÛU", '\u{302}'), ("ëeïiüuöoäaËEÏIÜUÖOÄA", '\u{308}'), ("ñnãaõoÑNÃAÕO", '\u{303}'), ("çcşsţtÇCŞS", '\u{327}'), ("čcšsžzřrěeňnČCŠSŽZ", '\u{30C}'),
        ("åaÅA", '\u{30A}'), ("őoűu", '\u{30B}'), ("ğgăa", '\u{306}'), ("āaēeīiōoūu", '\u{304}'), ("żzŻZ", '\u{307}'), ("ąaęeĄAĘE", '\u{328}'),
    ];
    T.iter().find_map(|(l, m)| { let c: Vec<char> = l.chars().collect(); c.chunks(2).find(|x| x[0] == p).map(|x| (x[1], *m)) })
}

/// Math symbols: LaTeX → Typst.
pub fn symbol(n: &str) -> Option<&'static str> {
    Some(SYMBOLS.iter().find(|s| s.0 == n)?.1)
}
pub const SYMBOLS: &[(&str, &str)] = &[
    ("alpha", "alpha"), ("beta", "beta"), ("gamma", "gamma"), ("delta", "delta"), ("epsilon", "epsilon.alt"), ("varepsilon", "epsilon"), ("zeta", "zeta"), ("eta", "eta"), ("theta", "theta"), ("vartheta", "theta.alt"), ("iota", "iota"), ("kappa", "kappa"),
    ("lambda", "lambda"), ("mu", "mu"), ("nu", "nu"), ("xi", "xi"), ("pi", "pi"), ("varpi", "pi.alt"), ("rho", "rho"), ("varrho", "rho.alt"), ("sigma", "sigma"), ("varsigma", "sigma.alt"), ("tau", "tau"), ("upsilon", "upsilon"), ("phi", "phi.alt"), ("varphi", "phi"),
    ("chi", "chi"), ("psi", "psi"), ("omega", "omega"), ("Gamma", "Gamma"), ("Delta", "Delta"), ("Theta", "Theta"), ("Lambda", "Lambda"), ("Xi", "Xi"), ("Pi", "Pi"), ("Sigma", "Sigma"), ("Upsilon", "Upsilon"), ("Phi", "Phi"), ("Psi", "Psi"), ("Omega", "Omega"),
    ("sum", "sum"), ("prod", "product"), ("coprod", "product.co"), ("int", "integral"), ("iint", "integral.double"), ("iiint", "integral.triple"), ("oint", "integral.cont"), ("bigcup", "union.big"), ("bigcap", "inter.big"), ("bigoplus", "plus.o.big"), ("bigotimes", "times.o.big"),
    ("le", "<="), ("leq", "<="), ("leqslant", "lt.eq.slant"), ("ge", ">="), ("geq", ">="), ("geqslant", "gt.eq.slant"), ("ne", "!="), ("neq", "!="), ("ll", "<<"), ("gg", ">>"), ("lt", "<"), ("gt", ">"), ("approx", "approx"), ("equiv", "equiv"), ("sim", "tilde.op"), ("simeq", "tilde.eq"), ("cong", "tilde.equiv"),
    ("propto", "prop"), ("pm", "plus.minus"), ("mp", "minus.plus"), ("times", "times"), ("div", "div"), ("cdot", "dot"), ("ast", "ast"), ("star", "star.op"), ("circ", "compose"), ("bullet", "bullet"), ("oplus", "plus.o"), ("ominus", "minus.o"), ("otimes", "times.o"), ("odot", "dot.o"), ("wedge", "and"), ("vee", "or"), ("land", "and"), ("lor", "or"),
    ("neg", "not"), ("lnot", "not"), ("cup", "union"), ("cap", "inter"), ("setminus", "without"), ("backslash", "backslash"), ("subset", "subset"), ("subseteq", "subset.eq"), ("supset", "supset"), ("supseteq", "supset.eq"), ("in", "in"), ("notin", "in.not"), ("ni", "in.rev"),
    ("forall", "forall"), ("exists", "exists"), ("nexists", "exists.not"), ("emptyset", "nothing"), ("varnothing", "nothing"), ("infty", "infinity"), ("partial", "partial"), ("nabla", "nabla"), ("hbar", "planck"), ("ell", "ell"), ("Re", "Re"), ("Im", "Im"), ("aleph", "aleph"), ("angle", "angle"), ("triangle", "triangle.t"),
    ("perp", "perp"), ("parallel", "parallel"), ("mid", "|"), ("vert", "|"), ("lvert", "|"), ("rvert", "|"), ("Vert", "‖"), ("lVert", "‖"), ("rVert", "‖"), ("langle", "⟨"), ("rangle", "⟩"), ("lfloor", "⌊"), ("rfloor", "⌋"), ("lceil", "⌈"), ("rceil", "⌉"),
    ("to", "->"), ("rightarrow", "->"), ("longrightarrow", "arrow.r.long"), ("leftarrow", "<-"), ("gets", "<-"), ("longleftarrow", "arrow.l.long"), ("leftrightarrow", "<->"), ("Rightarrow", "=>"), ("implies", "==>"), ("Longrightarrow", "==>"), ("Leftarrow", "arrow.l.double"), ("impliedby", "<=="), ("Leftrightarrow", "<=>"), ("iff", "<==>"),
    ("mapsto", "|->"), ("longmapsto", "arrow.r.long.bar"), ("uparrow", "arrow.t"), ("downarrow", "arrow.b"), ("updownarrow", "arrow.t.b"), ("nearrow", "arrow.tr"), ("searrow", "arrow.br"), ("hookrightarrow", "arrow.r.hook"), ("rightharpoonup", "harpoon.rt"), ("rightleftharpoons", "harpoons.rtlb"), ("leadsto", "arrow.r.squiggly"),
    ("ldots", "dots"), ("dots", "dots"), ("dotsc", "dots"), ("cdots", "dots.c"), ("dotsb", "dots.c"), ("vdots", "dots.v"), ("ddots", "dots.down"), ("prime", "prime"), ("dagger", "dagger"), ("degree", "degree"), ("therefore", "therefore"), ("because", "because"), ("top", "top"), ("bot", "bot"), ("vdash", "tack.r"), ("models", "models"), ("square", "square"), ("Box", "square"), ("blacksquare", "square.filled"), ("qed", "qed"), ("colon", "colon"), ("coloneqq", "colon.eq"), ("imath", "dotless.i"), ("jmath", "dotless.j"),
    ("sin", "sin"), ("cos", "cos"), ("tan", "tan"), ("cot", "cot"), ("sec", "sec"), ("csc", "csc"), ("arcsin", "arcsin"), ("arccos", "arccos"), ("arctan", "arctan"), ("sinh", "sinh"), ("cosh", "cosh"), ("tanh", "tanh"), ("ln", "ln"), ("log", "log"), ("lg", "lg"), ("exp", "exp"), ("lim", "lim"), ("limsup", "limsup"), ("liminf", "liminf"), ("max", "max"), ("min", "min"), ("sup", "sup"), ("inf", "inf"), ("det", "det"), ("dim", "dim"), ("ker", "ker"), ("gcd", "gcd"), ("arg", "arg"), ("deg", "deg"), ("Pr", "Pr"), ("hom", "hom"),
];

thread_local! { static LANG: std::cell::Cell<usize> = const { std::cell::Cell::new(0) }; }

pub fn read(file: &Path, bytes: &[u8]) -> Result<Imported> {
    let dir = file.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let mut t = Tex {
        dir, folders: vec![], kept: vec![], pics: Pictures::default(), notes: BTreeMap::new(), shift: 0, theorems: HashMap::new(), labels: HashSet::new(), keys: HashSet::new(), items: vec![], bib: vec![], title: [None, None, None], slides: false, depth: 0, open: vec![bytes.to_vec()],
    };
    let text = t.load(&decode(bytes), 0);
    let text = t.macros(&text);
    let (head, main) = match text.split_once("\\begin{document}") { Some((h, b)) => (h.to_string(), b.split("\\end{document}").next().unwrap_or("").to_string()), None => (String::new(), text.clone()) };
    if main.trim().is_empty() { return Err(Error::msg("Ce document LaTeX est vide.")) }

    // Preamble.
    let mut look = Look { size: 10.0, justify: true, first_line: true, after: 0.0, equations: main.contains("\\begin{equation}") || main.contains("\\begin{align}") || main.contains("\\begin{gather}"), numbering: Some("1.1".into()), ..Default::default() };
    let c: Vec<char> = head.chars().collect();
    let mut i = 0;
    let mut lang = None;
    let (mut class, mut packages) = (String::new(), HashSet::new());
    while i < c.len() {
        if c[i] != '\\' { i += 1; continue }
        i += 1;
        let n = name(&c, &mut i);
        match n.as_str() {
            "documentclass" => {
                let o = opt(&c, &mut i).unwrap_or_default();
                class = arg(&c, &mut i);
                for o in o.split(',').map(str::trim) {
                    match o { "11pt" => look.size = 11.0, "12pt" => look.size = 12.0, "twocolumn" => look.columns = 2, "letterpaper" => look.page = (612.0, 792.0), "a5paper" => look.page = (419.5, 595.3), "landscape" => look.page = (look.page.1, look.page.0), _ => {} }
                    if let Some(l) = language(o) { lang = Some(l) }
                }
            }
            "usepackage" | "RequirePackage" => {
                let o = opt(&c, &mut i).unwrap_or_default();
                let p = arg(&c, &mut i);
                if p == "babel" { for x in o.split(',') { if let Some(l) = language(x.trim().trim_start_matches("main=")) { lang = Some(l) } } }
                if p == "geometry" { margins(&o, &mut look) }
                packages.extend(p.split(',').map(|x| x.trim().to_string()));
            }
            "geometry" => { let o = arg(&c, &mut i); margins(&o, &mut look) }
            "setdefaultlanguage" | "setmainlanguage" => { opt(&c, &mut i); lang = language(arg(&c, &mut i).trim()).or(lang) }
            "graphicspath" => { let p = arg(&c, &mut i); t.folders = p.split(['{', '}']).map(|x| x.trim().trim_start_matches("./").to_string()).filter(|x| !x.is_empty()).map(|x| if x.ends_with('/') { x } else { x + "/" }).collect() }
            "title" | "author" | "date" => { opt(&c, &mut i); let a = arg(&c, &mut i); t.title[["title", "author", "date"].iter().position(|x| *x == n).unwrap_or(0)] = Some(a) }
            _ => {}
        }
    }
    let lang = lang.unwrap_or("en");
    LANG.with(|l| l.set(match lang { "fr" => 0, "de" => 2, _ => 1 }));
    look.lang = Some(lang.into());
    if packages.contains("parskip") { look.first_line = false; look.after = 6.0 }
    t.slides = class == "beamer";
    if t.slides { look = Look { page: (453.5, 255.1), margin: [28.0; 4], size: 13.0, first_line: false, after: 6.0, lang: look.lang, ..Default::default() } }
    if main.contains("\\chapter") { t.shift = 1 }

    // Bibliography.
    let mut all = text.clone();
    let mut bibs = pull(&mut all, "addbibresource");
    bibs.extend(pull(&mut all, "bibliography"));
    for b in bibs.iter().flat_map(|b| b.split(',')) {
        let Some((n, b)) = t.file(b.trim(), &["bib", ""]) else { t.note(&format!("missing:{}", b.trim())); continue };
        let s = decode(&b);
        for e in s.split('@').skip(1) {
            if let Some((_, k)) = e.split_once('{') { if let Some((k, _)) = k.split_once(',') { t.keys.insert(k.trim().to_string()); } }
        }
        let n = Path::new(&n).file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or(n);
        if !t.bib.contains(&n) { t.pics.files.push((n.clone(), s.into_bytes())); t.bib.push(n) }
    }
    t.items = pull(&mut all, "bibitem");
    if t.bib.is_empty() || !(main.contains("\\bibliography{") || main.contains("\\printbibliography")) { t.keys.clear() }

    let body = t.blocks(&main);
    // References: only to what exists and has a number.
    let alias: HashMap<String, String> = t.kept.iter().filter(|k| k.1 == "alias").filter_map(|k| k.2.split_once('|').map(|(a, b)| (a.to_string(), b.to_string()))).collect();
    let mut out = String::new();
    for (k, p) in body.split('\u{E110}').enumerate() {
        if k == 0 { out.push_str(p); continue }
        let (r, rest) = p.split_once('\u{E111}').unwrap_or((p, ""));
        let (kind, l) = r.split_once('|').unwrap_or(("0", r));
        let l = alias.get(l).map(String::as_str).unwrap_or(l);
        if t.labels.contains(l) { out.push_str(&if kind == "1" { format!("#ref(<{l}>)") } else { format!("#ref(<{l}>, supplement: none)") }) } else { t.note("ref"); out.push_str("??") }
        out.push_str(rest);
    }
    let plain = |t: &Tex<'_>, k: usize| t.title[k].clone().map(|s| s.replace(" \\and", ",").replace("\\and", ",")).filter(|s| !s.contains(['\\', '$', '{'])).map(|s| s.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|s| !s.is_empty());
    let (title, author) = (plain(&t, 0), plain(&t, 1));
    let mut notes: Vec<(String, usize)> = std::mem::take(&mut t.notes).into_iter().collect();
    notes.extend(t.pics.lost.iter().map(|f| (format!("format:{f}"), 1)));
    Ok(Imported { main: out, look, files: std::mem::take(&mut t.pics.files), notes, title, author, slides: None })
}

fn language(s: &str) -> Option<&'static str> {
    Some(match s { "french" | "francais" | "frenchb" | "acadian" | "canadien" => "fr", "german" | "ngerman" | "naustrian" | "nswissgerman" => "de", "english" | "british" | "american" | "UKenglish" | "USenglish" => "en", "italian" => "it", "spanish" => "es", "dutch" => "nl", "portuguese" | "brazil" => "pt", _ => return None })
}

fn margins(o: &str, look: &mut Look) {
    for p in o.split(',') {
        let (k, v) = p.split_once('=').unwrap_or((p, ""));
        if k.trim() == "a4paper" { look.page = (595.28, 841.89) }
        if k.trim() == "landscape" { look.page = (look.page.1, look.page.0) }
        let v = v.trim();
        let n = v.trim_end_matches(|c: char| c.is_ascii_alphabetic());
        let Ok(x) = n.parse::<f64>() else { continue };
        let pt = x * match &v[n.len()..] { "cm" => 28.35, "mm" => 2.835, "in" => 72.0, _ => 1.0 };
        match k.trim() {
            "margin" => look.margin = [pt; 4], "top" | "tmargin" => look.margin[0] = pt, "right" | "rmargin" | "outer" => look.margin[1] = pt, "bottom" | "bmargin" => look.margin[2] = pt, "left" | "lmargin" | "inner" => look.margin[3] = pt,
            "hmargin" => { look.margin[1] = pt; look.margin[3] = pt } "vmargin" => { look.margin[0] = pt; look.margin[2] = pt } _ => {}
        }
    }
}
