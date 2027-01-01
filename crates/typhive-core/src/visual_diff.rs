//! Two versions of a document compared page by page, in pictures (asked by the user on 31 Dec 2026). The old version (Git
//! commit or automatic backup) is written into a temporary folder, compiled there, then forgotten: neither the project nor its
//! Git repository is touched.
//!
//! What is coloured is what was REWRITTEN: the words of both documents are compared from start to finish, whatever their
//! page. A paragraph added on page 2 therefore does not colour the pages that follow, although every line moved.
use crate::error::{Error, Result};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use typst::layout::{Abs, Frame, FrameItem, Point, Transform};
use typst_layout::PagedDocument;

/// Box on a page: x, y, width, height, as a share of the page (0 to 1).
pub type Area = [f64; 4];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PageRow {
    /// Pages facing each other (from 0). `None`: page added, or removed.
    pub old: Option<usize>,
    pub new: Option<usize>,
    /// `same`; `text`: words or images changed; `look`: same words, but drawn or placed differently.
    pub kind: &'static str,
    pub old_areas: Vec<Area>,
    pub new_areas: Vec<Area>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualDiff {
    /// `old` or `new`: this version does not compile, `error` says why (no rows).
    pub broken: Option<&'static str>,
    pub error: Option<crate::engine::Diag>,
    pub rows: Vec<PageRow>,
    /// Words written, words taken away.
    pub added: usize,
    pub removed: usize,
    /// Width / height of each page.
    pub old_ratios: Vec<f64>,
    pub new_ratios: Vec<f64>,
}

// ───────────────────────── old version, in a temporary folder ─────────────────────────

/// Folder erased as soon as it is no longer used.
pub struct Checkout(PathBuf);

impl Checkout {
    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Checkout {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// `key`: `git:<commit>` or `backup:<name>`.
pub fn checkout(data: &Path, root: &Path, key: &str) -> Result<Checkout> {
    static TURN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let dir = std::env::temp_dir().join(format!("typhiv-version-{}-{}", std::process::id(), TURN.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    let out = Checkout(dir);
    std::fs::create_dir_all(out.path())?;
    match key.split_once(':') {
        Some(("git", commit)) => crate::git::Git::new(root).write_version(commit, out.path())?,
        Some(("backup", id)) => crate::backup::extract(data, root, id, out.path())?,
        _ => return Err(Error::msg("Version inconnue.")),
    }
    Ok(out)
}

// ───────────────────────── words of a document ─────────────────────────

#[derive(Debug, Clone)]
struct Word {
    /// Compared text: without the hyphens, a word cut at the end of a line stays the same word.
    key: String,
    /// Page and box of each piece (points).
    at: Vec<(usize, Area)>,
}

#[derive(Default)]
struct Reader {
    page: usize,
    words: Vec<Word>,
    images: Vec<(u64, usize, Area)>,
    /// The next glyph may continue the last word: right end, baseline, letter size.
    open: Option<(f64, f64, f64)>,
}

fn hyphen(c: char) -> bool {
    matches!(c, '-' | '\u{ad}' | '\u{2010}' | '\u{2011}')
}

fn boxed(ts: Transform, a: Point, b: Point) -> Area {
    let corners = [a, b, Point::new(a.x, b.y), Point::new(b.x, a.y)].map(|p| p.transform(ts));
    let (x0, x1) = corners.iter().fold((f64::MAX, f64::MIN), |(l, h), p| (l.min(p.x.to_pt()), h.max(p.x.to_pt())));
    let (y0, y1) = corners.iter().fold((f64::MAX, f64::MIN), |(l, h), p| (l.min(p.y.to_pt()), h.max(p.y.to_pt())));
    [x0, y0, x1 - x0, y1 - y0]
}

impl Reader {
    fn frame(&mut self, frame: &Frame, ts: Transform) {
        for (pos, item) in frame.items() {
            match item {
                FrameItem::Group(g) => self.frame(&g.frame, ts.pre_concat(Transform::translate(pos.x, pos.y)).pre_concat(g.transform)),
                FrameItem::Image(image, size, _) => {
                    let mut h = DefaultHasher::new();
                    image.hash(&mut h);
                    self.images.push((h.finish(), self.page, boxed(ts, *pos, Point::new(pos.x + size.x, pos.y + size.y))));
                }
                FrameItem::Text(t) => {
                    let size = t.size.to_pt();
                    let mut x = 0.0;
                    for g in &t.glyphs {
                        let wide = g.x_advance.at(t.size).to_pt();
                        let text = t.text.get(g.range()).unwrap_or_default();
                        if text.chars().all(char::is_whitespace) && !text.is_empty() {
                            self.open = None;
                        } else {
                            let area = boxed(ts, Point::new(pos.x + Abs::pt(x), pos.y - Abs::pt(size * 0.8)), Point::new(pos.x + Abs::pt(x + wide), pos.y + Abs::pt(size * 0.25)));
                            self.glyph(text, area, size);
                        }
                        x += wide;
                    }
                }
                _ => {}
            }
        }
    }

    fn glyph(&mut self, text: &str, area: Area, size: f64) {
        let (left, base) = (area[0], area[1] + area[3]);
        let follows = self.open.is_some_and(|(end, line, _)| (left - end).abs() < size * 0.12 && (base - line).abs() < size * 0.1);
        match self.words.last_mut().filter(|_| follows) {
            Some(w) => {
                w.key.push_str(text);
                if let Some((_, a)) = w.at.last_mut() {
                    *a = join(*a, area);
                }
            }
            None => self.words.push(Word { key: text.into(), at: vec![(self.page, area)] }),
        }
        self.open = Some((left + area[2], base, size));
    }
}

fn join(a: Area, b: Area) -> Area {
    let (x, y) = (a[0].min(b[0]), a[1].min(b[1]));
    [x, y, (a[0] + a[2]).max(b[0] + b[2]) - x, (a[1] + a[3]).max(b[1] + b[3]) - y]
}

struct Read {
    /// Text itself, in order, words cut at the end of a line put back together.
    words: Vec<Word>,
    /// Header and footer: repeated on most pages, they would cut the text at each page.
    running: Vec<Word>,
    images: Vec<(u64, usize, Area)>,
}

fn read(doc: &PagedDocument, pages: &[usize]) -> Read {
    let mut r = Reader::default();
    for (k, &i) in pages.iter().enumerate() {
        r.page = k;
        r.open = None;
        r.frame(&doc.pages()[i].frame, Transform::identity());
    }
    // Same text (numbers aside) at the same height, in the margins of most pages.
    let height = |k: usize| doc.pages()[pages[k]].frame.height().to_pt();
    let place = |w: &Word| {
        let (page, a) = w.at[0];
        let margin = a[1] + a[3] < height(page) * 0.12 || a[1] > height(page) * 0.88;
        margin.then(|| (w.key.chars().filter(|c| !c.is_numeric()).collect::<String>(), a[1].round() as i64))
    };
    let mut seen: HashMap<(String, i64), HashSet<usize>> = HashMap::new();
    for w in &r.words {
        if let Some(p) = place(w) {
            seen.entry(p).or_default().insert(w.at[0].0);
        }
    }
    let most = 3.max(pages.len() * 6 / 10);
    let (running, body): (Vec<Word>, Vec<Word>) = r.words.into_iter().partition(|w| place(w).is_some_and(|p| seen[&p].len() >= most));
    let mut words: Vec<Word> = Vec::with_capacity(body.len());
    for w in body {
        let cut = words.last().is_some_and(|p| {
            let (a, b) = (p.at[p.at.len() - 1], w.at[0]);
            p.key.chars().count() > 1 && p.key.ends_with(hyphen) && (a.0 != b.0 || b.1[1] > a.1[1] + a.1[3] * 0.5)
        });
        match words.last_mut().filter(|_| cut) {
            Some(p) => {
                p.key.push_str(&w.key);
                p.at.extend(w.at);
            }
            None => words.push(w),
        }
    }
    for w in &mut words {
        let bare: String = w.key.chars().filter(|c| !hyphen(*c)).collect();
        if !bare.is_empty() {
            w.key = bare;
        }
    }
    Read { words, running, images: r.images }
}

// ───────────────────────── comparing two lists of words ─────────────────────────

/// Pairs of equal words, in order. First the words found once on each side (they hold the text in place), then the
/// shortest path between them.
fn matches(a: &[u32], b: &[u32]) -> Vec<(usize, usize)> {
    let mut out = vec![];
    let mut todo = vec![(0..a.len(), 0..b.len())];
    while let Some((mut ra, mut rb)) = todo.pop() {
        while !ra.is_empty() && !rb.is_empty() && a[ra.start] == b[rb.start] {
            out.push((ra.start, rb.start));
            ra.start += 1;
            rb.start += 1;
        }
        while !ra.is_empty() && !rb.is_empty() && a[ra.end - 1] == b[rb.end - 1] {
            ra.end -= 1;
            rb.end -= 1;
            out.push((ra.end, rb.end));
        }
        if ra.is_empty() || rb.is_empty() {
            continue;
        }
        let anchors = unique(a, b, &ra, &rb);
        if anchors.is_empty() {
            shortest(&a[ra.clone()], &b[rb.clone()], &mut |i, j| out.push((ra.start + i, rb.start + j)));
            continue;
        }
        let (mut i, mut j) = (ra.start, rb.start);
        for (x, y) in anchors {
            out.push((x, y));
            todo.push((i..x, j..y));
            (i, j) = (x + 1, y + 1);
        }
        todo.push((i..ra.end, j..rb.end));
    }
    out.sort_unstable();
    out
}

/// Words found once on each side, kept in increasing order on both (longest such list).
fn unique(a: &[u32], b: &[u32], ra: &std::ops::Range<usize>, rb: &std::ops::Range<usize>) -> Vec<(usize, usize)> {
    let once = |s: &[u32], r: &std::ops::Range<usize>| {
        let mut at: HashMap<u32, Option<usize>> = HashMap::new();
        for i in r.clone() {
            at.entry(s[i]).and_modify(|x| *x = None).or_insert(Some(i));
        }
        at
    };
    let there = once(b, rb);
    let mut pairs: Vec<(usize, usize)> = once(a, ra).into_iter().filter_map(|(w, i)| Some((i?, (*there.get(&w)?)?))).collect();
    pairs.sort_unstable();
    let mut ends: Vec<usize> = vec![];
    let mut before = vec![usize::MAX; pairs.len()];
    for k in 0..pairs.len() {
        let at = ends.partition_point(|&e| pairs[e].1 < pairs[k].1);
        if at > 0 {
            before[k] = ends[at - 1];
        }
        if at == ends.len() { ends.push(k) } else { ends[at] = k }
    }
    let mut out = vec![];
    let mut k = ends.last().copied().unwrap_or(usize::MAX);
    while k != usize::MAX {
        out.push(pairs[k]);
        k = before[k];
    }
    out.reverse();
    out
}

/// Myers. Two texts with nothing in common are given up beyond `MOST` changes: they are then entirely different.
fn shortest(a: &[u32], b: &[u32], found: &mut dyn FnMut(usize, usize)) {
    const MOST: usize = 1500;
    let (n, m) = (a.len() as isize, b.len() as isize);
    let mut trace: Vec<Vec<isize>> = vec![];
    let mut v: HashMap<isize, isize> = HashMap::from([(1, 0)]);
    let mut end = None;
    for d in 0..=((n + m) as usize).min(MOST) as isize {
        let mut line = Vec::with_capacity(d as usize + 1);
        for k in (-d..=d).step_by(2) {
            let get = |k: isize| v.get(&k).copied().unwrap_or(-1);
            let mut x = if k == -d || (k != d && get(k - 1) < get(k + 1)) { get(k + 1) } else { get(k - 1) + 1 };
            while x < n && x - k < m && x - k >= 0 && a[x as usize] == b[(x - k) as usize] {
                x += 1;
            }
            v.insert(k, x);
            line.push(x);
            if x >= n && x - k >= m {
                end = Some(d);
            }
        }
        trace.push(line);
        if end.is_some() {
            break;
        }
    }
    let Some(d) = end else { return };
    let (mut x, mut y) = (n, m);
    for d in (0..=d).rev() {
        let k = x - y;
        let at = |k: isize| if d > 0 && k.abs() < d { trace[d as usize - 1][((k + d - 1) / 2) as usize] } else { -1 };
        let (px, py) = if d == 0 { (0, 0) } else {
            let from = if k == -d || (k != d && at(k - 1) < at(k + 1)) { k + 1 } else { k - 1 };
            (at(from), at(from) - from)
        };
        while x > px && y > py && x > 0 && y > 0 && a[x as usize - 1] == b[y as usize - 1] {
            x -= 1;
            y -= 1;
            found(x as usize, y as usize);
        }
        (x, y) = (px, py);
    }
}

// ───────────────────────── pages facing each other ─────────────────────────

/// Pages that have the most words in common face each other, in order; what is left was added or removed.
fn pair(weights: &HashMap<(usize, usize), usize>, n: usize, m: usize) -> Vec<(Option<usize>, Option<usize>)> {
    let mut best = vec![vec![0usize; m + 1]; n + 1];
    let w = |i: usize, j: usize| weights.get(&(i, j)).copied().unwrap_or(0);
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            let with = w(i, j);
            best[i][j] = best[i + 1][j].max(best[i][j + 1]).max(if with > 0 { with + best[i + 1][j + 1] } else { 0 });
        }
    }
    let (mut i, mut j) = (0, 0);
    let mut out = vec![];
    let (mut gone, mut born) = (vec![], vec![]);
    // Between two pairs: as many pages on both sides, they were rewritten.
    let close = |gone: &mut Vec<usize>, born: &mut Vec<usize>, out: &mut Vec<_>| {
        if gone.len() == born.len() {
            out.extend(gone.drain(..).zip(born.drain(..)).map(|(a, b)| (Some(a), Some(b))));
        } else {
            out.extend(gone.drain(..).map(|a| (Some(a), None)));
            out.extend(born.drain(..).map(|b| (None, Some(b))));
        }
    };
    while i < n && j < m {
        if w(i, j) > 0 && best[i][j] == w(i, j) + best[i + 1][j + 1] {
            close(&mut gone, &mut born, &mut out);
            out.push((Some(i), Some(j)));
            i += 1;
            j += 1;
        } else if best[i][j] == best[i + 1][j] {
            gone.push(i);
            i += 1;
        } else {
            born.push(j);
            j += 1;
        }
    }
    gone.extend(i..n);
    born.extend(j..m);
    close(&mut gone, &mut born, &mut out);
    out
}

/// Boxes of neighbouring words on a line make a single one.
fn lines(mut areas: Vec<Area>) -> Vec<Area> {
    let mut out: Vec<Area> = vec![];
    for a in areas.drain(..) {
        match out.last_mut() {
            Some(p) if (p[1] - a[1]).abs() < a[3] * 0.3 && a[0] >= p[0] && a[0] - (p[0] + p[2]) < a[3] * 0.6 => *p = join(*p, a),
            _ => out.push(a),
        }
    }
    out
}

/// Where two drawings of a page differ (points). `None`: identical.
fn drawing(a: &typst_layout::Page, b: &typst_layout::Page) -> Option<Vec<Area>> {
    const CELL: usize = 12;
    // Same drawing orders: no need to draw them (most pages of a long report).
    let orders = |p: &typst_layout::Page| { let mut h = DefaultHasher::new(); (&p.frame, &p.fill).hash(&mut h); h.finish() };
    if orders(a) == orders(b) {
        return None;
    }
    let draw = |p| typst_render::render(p, &typst_render::RenderOptions { pixel_per_pt: 1.0.into(), render_bleed: false });
    let (x, y) = (draw(a), draw(b));
    if (x.width(), x.height()) != (y.width(), y.height()) {
        return Some(vec![]);
    }
    let (w, h) = (x.width() as usize, x.height() as usize);
    let (cols, rows) = (w.div_ceil(CELL), h.div_ceil(CELL));
    let mut cells = vec![false; cols * rows];
    for (i, (p, q)) in x.data().chunks_exact(4).zip(y.data().chunks_exact(4)).enumerate() {
        if p.iter().zip(q).any(|(m, n)| m.abs_diff(*n) > 24) {
            cells[i / w / CELL * cols + i % w / CELL] = true;
        }
    }
    let touched = cells.iter().filter(|c| **c).count();
    if touched == 0 {
        return None;
    }
    // Half of the page moved: colouring it all would say nothing.
    if touched * 3 > cells.len() {
        return Some(vec![]);
    }
    let mut out = vec![];
    for start in 0..cells.len() {
        if !std::mem::take(&mut cells[start]) {
            continue;
        }
        let (mut left, mut right, mut top, mut bottom) = (start % cols, start % cols, start / cols, start / cols);
        let mut todo = vec![start];
        while let Some(c) = todo.pop() {
            let (cx, cy) = (c % cols, c / cols);
            (left, right, top, bottom) = (left.min(cx), right.max(cx), top.min(cy), bottom.max(cy));
            for ny in cy.saturating_sub(1)..=(cy + 1).min(rows - 1) {
                for nx in cx.saturating_sub(1)..=(cx + 1).min(cols - 1) {
                    if std::mem::take(&mut cells[ny * cols + nx]) {
                        todo.push(ny * cols + nx);
                    }
                }
            }
        }
        out.push([(left * CELL) as f64, (top * CELL) as f64, ((right - left + 1) * CELL) as f64, ((bottom - top + 1) * CELL) as f64]);
    }
    Some(out)
}

/// `old_pages`, `new_pages`: pages to compare (a slide in several steps only once, complete).
pub fn compare(old: &PagedDocument, old_pages: &[usize], new: &PagedDocument, new_pages: &[usize]) -> VisualDiff {
    let (a, b) = (read(old, old_pages), read(new, new_pages));
    let mut names: HashMap<String, u32> = HashMap::new();
    let mut ids = |words: &[Word]| -> Vec<u32> {
        words.iter().map(|w| { let n = names.len() as u32; *names.entry(w.key.clone()).or_insert(n) }).collect()
    };
    let (ia, ib) = (ids(&a.words), ids(&b.words));
    let same = matches(&ia, &ib);
    let (mut kept_a, mut kept_b) = (vec![false; ia.len()], vec![false; ib.len()]);
    let mut weights: HashMap<(usize, usize), usize> = HashMap::new();
    for &(i, j) in &same {
        kept_a[i] = true;
        kept_b[j] = true;
        *weights.entry((a.words[i].at[0].0, b.words[j].at[0].0)).or_default() += 2;
    }
    // Pages of images only: face to face if they show the same one, otherwise at the same rank.
    let empty = |r: &Read, n: usize| { let full: HashSet<usize> = r.words.iter().flat_map(|w| w.at.iter().map(|x| x.0)).collect(); (0..n).filter(|p| !full.contains(p)).collect::<Vec<_>>() };
    let shown = |r: &Read, p: usize| r.images.iter().filter(|i| i.1 == p).map(|i| i.0).collect::<Vec<_>>();
    let (ea, eb) = (empty(&a, old_pages.len()), empty(&b, new_pages.len()));
    for &i in ea.iter().take(400) {
        for &j in eb.iter().take(400) {
            if shown(&a, i) == shown(&b, j) {
                weights.insert((i, j), 2);
            } else if i == j {
                weights.insert((i, j), 1);
            }
        }
    }

    let (mut on_a, mut on_b): (Vec<Vec<Area>>, Vec<Vec<Area>>) = (vec![vec![]; old_pages.len()], vec![vec![]; new_pages.len()]);
    let mark = |words: &[Word], kept: &[bool], on: &mut Vec<Vec<Area>>| {
        for (w, _) in words.iter().zip(kept).filter(|(_, k)| !**k) {
            for (p, area) in &w.at { on[*p].push(*area) }
        }
        on.iter_mut().for_each(|v| *v = lines(std::mem::take(v)));
    };
    mark(&a.words, &kept_a, &mut on_a);
    mark(&b.words, &kept_b, &mut on_b);
    // Header, footer: a word is new if no page of the other version had it (page numbers do not count).
    let bare = |w: &Word| w.key.chars().filter(|c| !c.is_numeric()).collect::<String>();
    let known = |r: &Read| r.running.iter().chain(&r.words).map(bare).collect::<HashSet<_>>();
    for (r, others, on) in [(&a, known(&b), &mut on_a), (&b, known(&a), &mut on_b)] {
        for w in r.running.iter().filter(|w| bare(w).chars().any(char::is_alphabetic) && !others.contains(&bare(w))) {
            on[w.at[0].0].push(w.at[0].1);
        }
    }
    // Images: as many of each on both sides, whatever their page.
    let count = |r: &Read| r.images.iter().fold(HashMap::<u64, usize>::new(), |mut m, i| { *m.entry(i.0).or_default() += 1; m });
    for (r, mut others, on) in [(&a, count(&b), &mut on_a), (&b, count(&a), &mut on_b)] {
        for (h, p, area) in &r.images {
            match others.get_mut(h).filter(|n| **n > 0) {
                Some(n) => *n -= 1,
                None => on[*p].push(*area),
            }
        }
    }

    let rows = pair(&weights, old_pages.len(), new_pages.len());
    // Pages without any coloured word: their drawing tells whether they are the same. Several at once, it is the longest part.
    let looks: Vec<(usize, usize, usize)> = rows.iter().enumerate().filter_map(|(k, r)| match r { (Some(i), Some(j)) if on_a[*i].is_empty() && on_b[*j].is_empty() => Some((k, *i, *j)), _ => None }).collect();
    let mut seen: HashMap<usize, Option<Vec<Area>>> = HashMap::new();
    let hands = std::thread::available_parallelism().map_or(2, |n| n.get().div_ceil(2)).clamp(1, 6);
    std::thread::scope(|s| {
        let jobs: Vec<_> = looks.chunks(looks.len().div_ceil(hands).max(1)).map(|part| s.spawn(move || {
            part.iter().map(|(k, i, j)| (*k, drawing(&old.pages()[old_pages[*i]], &new.pages()[new_pages[*j]]))).collect::<Vec<_>>()
        })).collect();
        for j in jobs { seen.extend(j.join().unwrap_or_default()) }
    });
    let size = |doc: &PagedDocument, i: usize| { let f = &doc.pages()[i].frame; (f.width().to_pt().max(1.0), f.height().to_pt().max(1.0)) };
    let share = |areas: &[Area], (w, h): (f64, f64)| areas.iter().map(|a| [a[0] / w, a[1] / h, a[2] / w, a[3] / h]).collect::<Vec<_>>();
    let rows = rows.into_iter().enumerate().map(|(k, (i, j))| {
        let drawn = seen.get(&k);
        let boxes = |at: Option<usize>, on: &[Vec<Area>], doc: &PagedDocument, pages: &[usize]| at.map_or(vec![], |p| {
            share(drawn.and_then(|d| d.as_deref()).unwrap_or(&on[p]), size(doc, pages[p]))
        });
        PageRow {
            old: i.map(|i| old_pages[i]), new: j.map(|j| new_pages[j]),
            kind: match drawn { Some(None) => "same", Some(Some(_)) => "look", None => "text" },
            // A whole page added or removed: the interface says it, colouring every word would add nothing.
            old_areas: if j.is_none() { vec![] } else { boxes(i, &on_a, old, old_pages) },
            new_areas: if i.is_none() { vec![] } else { boxes(j, &on_b, new, new_pages) },
        }
    }).collect();
    let ratio = |doc: &PagedDocument| (0..doc.pages().len()).map(|i| { let (w, h) = size(doc, i); w / h }).collect();
    VisualDiff {
        broken: None, error: None, rows,
        added: kept_b.iter().filter(|k| !**k).count(), removed: kept_a.iter().filter(|k| !**k).count(),
        old_ratios: ratio(old), new_ratios: ratio(new),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_matched_in_order_and_as_many_as_possible() {
        let mut seed = 7u64;
        let mut next = |n: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % n };
        for round in 0..400 {
            let (n, m, letters) = (next(14) as usize, next(14) as usize, 1 + next(6));
            let a: Vec<u32> = (0..n).map(|_| next(letters) as u32).collect();
            let b: Vec<u32> = (0..m).map(|_| next(letters) as u32).collect();
            let got = matches(&a, &b);
            assert!(got.iter().all(|(i, j)| a[*i] == b[*j]) && got.windows(2).all(|w| w[0].0 < w[1].0 && w[0].1 < w[1].1), "{round}: {a:?} {b:?} {got:?}");
            // `shortest` alone gives the longest common list.
            let mut lcs = vec![vec![0; m + 1]; n + 1];
            for i in (0..n).rev() { for j in (0..m).rev() { lcs[i][j] = if a[i] == b[j] { 1 + lcs[i + 1][j + 1] } else { lcs[i + 1][j].max(lcs[i][j + 1]) } } }
            let mut k = 0;
            shortest(&a, &b, &mut |i, j| { assert_eq!(a[i], b[j]); k += 1 });
            assert_eq!(k, lcs[0][0], "{a:?} {b:?}");
        }
        let long: Vec<u32> = (0..20_000).collect();
        let other: Vec<u32> = (30_000..50_000).collect();
        assert!(matches(&long, &other).is_empty());
        assert_eq!(matches(&long, &long).len(), 20_000);
    }

    #[test]
    fn pages_keep_their_order() {
        let w = HashMap::from([((0, 0), 5), ((1, 2), 5), ((2, 3), 1)]);
        assert_eq!(pair(&w, 3, 4), [(Some(0), Some(0)), (None, Some(1)), (Some(1), Some(2)), (Some(2), Some(3))]);
        assert_eq!(pair(&HashMap::new(), 1, 1), [(Some(0), Some(0))], "page entièrement réécrite");
        assert_eq!(pair(&HashMap::new(), 1, 2), [(Some(0), None), (None, Some(0)), (None, Some(1))]);
    }
}
