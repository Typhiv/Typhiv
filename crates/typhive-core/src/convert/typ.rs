//! Writing clean Typst from any text: nothing coming from other software becomes code by accident.

/// Typst text being built. After a `#call[…]`, "(", "[", "." or ";" would be read as part of the call.
#[derive(Default, Clone, Debug)]
pub struct Out {
    pub s: String,
    after_code: bool,
}

impl Out {
    /// Code already in Typst, added as is; `call`: it ends with a `#…(…)` or `#…[…]` call.
    pub fn code(&mut self, code: &str, call: bool) {
        if code.is_empty() {
            return;
        }
        self.gap(code);
        self.s.push_str(code);
        self.after_code = call;
    }
    /// Text to display exactly.
    pub fn text(&mut self, text: &str) {
        for (k, piece) in urls(text).into_iter().enumerate() {
            if k % 2 == 1 {
                self.code(&format!("#link({})", string(piece)), true);
            } else if !piece.is_empty() {
                let e = esc(piece);
                self.gap(&e);
                self.s.push_str(&e);
                self.after_code = false;
            }
        }
    }
    fn gap(&mut self, next: &str) {
        let glued = next.starts_with(['(', '[', ';']) || next.starts_with('.') && next[1..].starts_with(|c: char| c.is_alphabetic() || c == '_');
        if self.after_code && glued {
            self.s.push(';');
        }
    }
}

/// Splits around web addresses: odd pieces are addresses.
fn urls(text: &str) -> Vec<&str> {
    let (mut out, mut from, mut seek) = (vec![], 0, 0);
    while let Some(a) = ["https://", "http://"].iter().filter_map(|p| text[seek..].find(p)).min().map(|a| a + seek) {
        let tail = &text[a..];
        let end = tail.find(|c: char| c.is_whitespace() || "<>\"«»“”".contains(c)).unwrap_or(tail.len());
        let mut url = tail[..end].trim_end_matches(['.', ',', ';', ':', '!', '?', '\'', '…', '’']);
        while url.ends_with(')') && url.matches(')').count() > url.matches('(').count() {
            url = &url[..url.len() - 1];
        }
        if url.len() <= "https://".len() {
            seek = a + "http://".len(); // "https://" on its own: text
            continue;
        }
        out.push(&text[from..a]);
        out.push(url);
        from = a + url.len();
        seek = from;
    }
    out.push(&text[from..]);
    out
}

/// Text → Typst, with nothing interpreted. The start of a line is `line_start`'s business.
pub fn esc(text: &str) -> String {
    let c: Vec<char> = text.chars().filter(|c| !c.is_control() || *c == '\n' || *c == '\t').map(|c| if c == '\n' || c == '\t' { ' ' } else { c }).collect();
    let mut out = String::with_capacity(text.len() + 8);
    for (i, &ch) in c.iter().enumerate() {
        let (before, after) = (i.checked_sub(1).map(|k| c[k]), c.get(i + 1).copied());
        let word = |x: Option<char>| x.is_some_and(char::is_alphanumeric);
        let special = match ch {
            '\\' | '#' | '$' | '`' | '<' | '@' | '[' | ']' | '~' => true,
            '*' | '_' => !(word(before) && word(after)),
            '/' => matches!(before, Some('/')) || matches!(after, Some('/' | '*')),
            '-' => matches!(before, Some('-')) || (ch == '-' && after == Some('?')),
            // "1'250": after a digit, Typst would draw the sign for feet or minutes.
            '\'' | '"' => before.is_some_and(|b| b.is_ascii_digit()),
            ' ' if before == Some(' ') => continue,
            _ => false,
        };
        if special {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// Start of a paragraph or line: "-", "+", "=", "/" and "1." would make a list or a heading.
pub fn line_start(s: &str) -> String {
    let t = s.trim_start();
    let digits = t.chars().take_while(char::is_ascii_digit).count();
    let blank = |r: &str| r.is_empty() || r.starts_with(' ') || r.starts_with('\n');
    if t.starts_with('=') && blank(t.trim_start_matches('=')) || (t.starts_with(['-', '+', '/']) && blank(&t[1..])) {
        format!("\\{t}")
    } else if digits > 0 && t[digits..].starts_with('.') && blank(&t[digits + 1..]) {
        format!("{}\\{}", &t[..digits], &t[digits..])
    } else {
        t.to_string()
    }
}

/// Quoted string for Typst code.
pub fn string(s: &str) -> String {
    let mut out = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out + "\""
}

/// Formatting of a piece of text.
#[derive(Default, Clone, Debug, PartialEq)]
pub struct Fmt {
    pub bold: bool,
    pub italic: bool,
    pub under: bool,
    pub strike: bool,
    pub sup: bool,
    pub sub: bool,
    pub caps: bool,
    /// Written in capitals by the software, not by the author.
    pub upper: bool,
    pub mono: bool,
    /// `rrggbb`
    pub color: Option<String>,
    pub mark: Option<String>,
    /// Size in points.
    pub size: Option<f64>,
}

#[derive(Clone, Debug)]
pub enum Piece {
    Text(String, Fmt),
    /// Typst code; `true`: ends with a call.
    Code(String, bool),
    Break,
}

/// Pieces of text → Typst: neighbours with the same formatting are merged, spaces move out of bold and italics.
pub fn pieces(list: &[Piece]) -> String {
    let mut merged: Vec<Piece> = vec![];
    for p in list {
        match (merged.last_mut(), p) {
            (_, Piece::Text(t, _)) if t.is_empty() => {}
            (Some(Piece::Text(a, f)), Piece::Text(b, g)) if f == g || b.trim().is_empty() && !g.under && g.mark.is_none() => a.push_str(b),
            _ => merged.push(p.clone()),
        }
    }
    let mut out = Out::default();
    for (i, p) in merged.iter().enumerate() {
        match p {
            Piece::Code(c, call) => out.code(c, *call),
            Piece::Break => {
                if out.s.trim().is_empty() || i + 1 == merged.len() {
                    continue; // nothing before or after: a line break would have no effect
                }
                out.code(" \\\n", false);
            }
            Piece::Text(t, f) if *f == Fmt::default() => out.text(t),
            Piece::Text(t, f) => {
                let core = t.trim();
                if core.is_empty() {
                    out.text(t);
                    continue;
                }
                let lead = &t[..t.len() - t.trim_start().len()];
                let tail = &t[t.trim_end().len()..];
                out.text(lead);
                let before = out.s.chars().last();
                let after = tail.chars().next().or_else(|| match merged.get(i + 1) {
                    Some(Piece::Text(n, _)) => n.chars().next(),
                    _ => None,
                });
                let free = |c: Option<char>| !c.is_some_and(char::is_alphanumeric);
                let (code, call) = styled(core, f, free(before) && free(after));
                out.code(&code, call);
                out.text(tail);
            }
        }
    }
    out.s
}

fn styled(core: &str, f: &Fmt, free: bool) -> (String, bool) {
    let mut inner = Out::default();
    let mut call = false;
    if f.mono {
        // `raw`: no character to escape.
        let c = if !core.contains('`') && free { (format!("`{core}`"), false) } else { (format!("#raw({})", string(core)), true) };
        inner.code(&c.0, c.1);
        call = c.1;
    } else {
        inner.text(core);
    }
    let mut s = inner.s;
    let mut wrap = |on: bool, open: &str| {
        if on {
            s = format!("{open}[{s}]");
            call = true;
        }
    };
    wrap(f.sup, "#super");
    wrap(f.sub && !f.sup, "#sub");
    wrap(f.caps, "#smallcaps");
    wrap(f.upper && !f.mono, "#upper");
    wrap(f.under, "#underline");
    wrap(f.strike, "#strike");
    if let Some(m) = &f.mark {
        wrap(true, &format!("#highlight(fill: rgb(\"#{m}\"))"));
    }
    let mut args = vec![];
    if let Some(c) = &f.color {
        args.push(format!("fill: rgb(\"#{c}\")"));
    }
    if let Some(z) = f.size {
        args.push(format!("size: {}", pt(z)));
    }
    if !args.is_empty() {
        wrap(true, &format!("#text({})", args.join(", ")));
    }
    for (on, sign, name) in [(f.italic, '_', "#emph"), (f.bold, '*', "#strong")] {
        if on {
            // "_" and "*" only at the edge of a word, and without the same sign inside.
            if free && !s.contains(sign) {
                s = format!("{sign}{s}{sign}");
                call = false;
            } else {
                s = format!("{name}[{s}]");
                call = true;
            }
        }
    }
    (s, call)
}

/// Length in points, without useless digits.
pub fn pt(v: f64) -> String {
    format!("{}pt", num(v))
}
pub fn cm(v: f64) -> String {
    format!("{}cm", num(v / 72.0 * 2.54))
}
pub fn num(v: f64) -> String {
    let s = format!("{v:.2}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s == "-0" { "0".into() } else { s.into() }
}

/// Indents every line, except inside code blocks (their spaces matter).
pub fn indent(s: &str, by: usize) -> String {
    let pad = " ".repeat(by);
    let mut fence = false;
    s.lines()
        .map(|l| {
            let was = fence;
            if l.trim_start().starts_with("```") {
                fence = !fence;
            }
            if l.is_empty() || was && fence { l.to_string() } else { format!("{pad}{l}") }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Content in brackets, on one line if short.
pub fn content(s: &str) -> String {
    let s = s.trim();
    if s.contains('\n') { format!("[\n{}\n]", indent(s, 2)) } else { format!("[{s}]") }
}

/// Code block.
pub fn fence(code: &str, lang: &str) -> String {
    let mut fence = "```".to_string();
    while code.contains(&fence) { fence.push('`') }
    let lang: String = lang.chars().filter(|c| c.is_ascii_alphanumeric() || "+#-".contains(*c)).collect();
    format!("{fence}{lang}\n{code}\n{fence}")
}

/// A table cell.
#[derive(Default, Clone, Debug)]
pub struct Cell {
    pub body: String,
    pub cols: usize,
    pub rows: usize,
    pub fill: Option<String>,
    /// "center", "right", "horizon"…
    pub align: Option<String>,
    /// Borders of this cell alone (Typst code).
    pub stroke: Option<String>,
}

#[derive(Default, Clone, Debug)]
pub struct Table {
    /// Column widths in points (0: unknown).
    pub widths: Vec<f64>,
    pub rows: Vec<Vec<Cell>>,
    /// Header rows, repeated at the top of each page.
    pub header: usize,
    pub borders: bool,
    /// Exact borders (Typst code), instead of the usual ones.
    pub stroke: Option<String>,
    /// Lines drawn one by one: "table.hline(…)".
    pub rules: Vec<String>,
    /// Layout columns ("#grid") rather than a real table.
    pub grid: bool,
    /// Available space in points: a table almost as wide takes the whole line.
    pub room: f64,
    /// Cell content already written as blocks (lists included): nothing to escape at the start.
    pub ready: bool,
}

pub fn table(t: &Table) -> String {
    let n = t.widths.len().max(1);
    let total: f64 = t.widths.iter().sum();
    let cols = if t.widths.iter().any(|w| *w <= 0.0) {
        n.to_string()
    } else {
        let full = t.room > 0.0 && total > t.room * 0.85;
        let min = t.widths.iter().cloned().fold(f64::MAX, f64::min).max(1.0);
        let one = |w: &f64| if full { format!("{}fr", num((w / min * 100.0).round() / 100.0)) } else { cm(if t.grid { (*w - 6.0).max(1.0) } else { *w }) };
        let l: Vec<String> = t.widths.iter().map(one).collect();
        if full && n > 1 && l.iter().all(|x| *x == l[0]) { format!("(1fr,) * {n}") } else { format!("({}{})", l.join(", "), if n == 1 { "," } else { "" }) }
    };
    // Alignment and background of most cells: stated only once.
    let cells = || t.rows.iter().flatten();
    let common = |get: &dyn Fn(&Cell) -> Option<String>| {
        let mut count: Vec<(Option<String>, usize)> = vec![];
        for v in cells().map(get) {
            match count.iter_mut().find(|(x, _)| *x == v) {
                Some(c) => c.1 += 1,
                None => count.push((v, 1)),
            }
        }
        count.into_iter().max_by_key(|c| c.1).and_then(|c| c.0)
    };
    let align = common(&|c| c.align.clone());
    let kind = if t.grid { "grid" } else { "table" };
    let mut out = format!("#{kind}(\n  columns: {cols},\n");
    if let Some(a) = &align {
        out.push_str(&format!("  align: {a},\n"));
    }
    if t.grid {
        out.push_str("  gutter: 8pt,\n");
        if cells().any(|c| c.fill.is_some()) { out.push_str("  inset: 6pt,\n") }
    } else if let Some(s) = &t.stroke {
        out.push_str(&format!("  stroke: {s},\n"));
    } else if !t.borders {
        out.push_str("  stroke: none,\n");
    }
    for r in &t.rules { out.push_str(&format!("  {r},\n")) }
    let row = |r: &[Cell]| {
        r.iter()
            .map(|c| {
                let mut args = vec![];
                if c.cols > 1 { args.push(format!("colspan: {}", c.cols)) }
                if c.rows > 1 { args.push(format!("rowspan: {}", c.rows)) }
                if let Some(f) = &c.fill { args.push(format!("fill: rgb(\"#{f}\")")) }
                if let Some(s) = &c.stroke { args.push(format!("stroke: {s}")) }
                if c.align != align { args.push(format!("align: {}", c.align.as_deref().unwrap_or("start"))) }
                let body = content(&if t.ready { c.body.clone() } else { line_start(&c.body) });
                if args.is_empty() { body } else { format!("{kind}.cell({}){body}", args.join(", ")) }
            })
            .collect::<Vec<_>>()
            .join(", ")
    };
    let head = t.header.min(t.rows.len().saturating_sub(1));
    if head > 0 {
        out.push_str(&format!("  {kind}.header(\n"));
        for r in &t.rows[..head] {
            out.push_str(&format!("{},\n", indent(&row(r), 4)));
        }
        out.push_str("  ),\n");
    }
    for r in &t.rows[head..] {
        if !r.is_empty() {
            out.push_str(&format!("{},\n", indent(&row(r), 2)));
        }
    }
    out + ")"
}
