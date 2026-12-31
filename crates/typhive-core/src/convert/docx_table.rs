//! Tables of a Word file: borders and colours of the table styles ("Grid Table 4"…), first row, first column, banded rows.
use std::collections::HashMap;

use super::office::*;
use super::typ::{self, Table};

/// A border: thickness in points and colour. `None`: no line, written on purpose.
pub type Line = Option<(f64, String)>;
/// Top, right, bottom, left, between rows, between columns. `None`: nothing written, the rest decides.
pub type Edges = [Option<Line>; 6];

/// Look of a table, or of a part of it (first row, one row out of two…).
#[derive(Default, Clone, Debug)]
pub struct Part {
    pub edges: Edges,
    pub fill: Option<String>,
    pub run: Vec<(&'static str, String)>,
}

pub fn line(n: Node<'_, '_>) -> Line {
    if matches!(at(n, "val"), Some("none" | "nil")) { return None }
    let wide = float(at(n, "sz")).unwrap_or(4.0) / 8.0;
    let wide = if at(n, "val") == Some("double") { wide * 2.0 } else { wide };
    Some((wide.clamp(0.25, 12.0), at(n, "color").and_then(hex).unwrap_or_else(|| "000000".into())))
}

pub fn edges(borders: Option<Node<'_, '_>>) -> Edges {
    let get = |names: &[&str]| borders.and_then(|b| names.iter().find_map(|n| child(b, n))).map(line);
    [get(&["top"]), get(&["right", "end"]), get(&["bottom"]), get(&["left", "start"]), get(&["insideH"]), get(&["insideV"])]
}

/// `over` on top of `under`.
pub fn mix(under: &Edges, over: &Edges) -> Edges {
    std::array::from_fn(|k| over[k].clone().or_else(|| under[k].clone()))
}

/// Typst stroke.
pub fn stroke((wide, color): &(f64, String)) -> String {
    if color == "000000" { typ::pt(*wide) } else { format!("{} + rgb(\"#{color}\")", typ::pt(*wide)) }
}

/// Borders around a text: one stroke if the four sides are the same.
pub fn frame(sides: &[Line]) -> Option<String> {
    if sides.iter().all(Option::is_none) { return None }
    if sides.len() == 4 && sides.iter().all(|s| *s == sides[0]) { return sides[0].as_ref().map(stroke) }
    let l: Vec<String> = ["top", "right", "bottom", "left"].iter().zip(sides).filter_map(|(k, s)| Some(format!("{k}: {}", stroke(s.as_ref()?)))).collect();
    Some(format!("({})", l.join(", ")))
}

/// Which parts of the style this table uses (`w:tblLook`).
#[derive(Clone, Copy, Default)]
pub struct Use { pub first_row: bool, pub last_row: bool, pub first_col: bool, pub last_col: bool, pub rows: bool, pub cols: bool }

pub fn used(look: Option<Node<'_, '_>>) -> Use {
    let Some(l) = look else { return Use { first_row: true, first_col: true, rows: true, ..Default::default() } };
    let bits = at(l, "val").and_then(|v| u32::from_str_radix(v, 16).ok()).unwrap_or(0);
    let on = |name: &str, bit: u32| at(l, name).map_or(bits & bit != 0, |v| matches!(v, "1" | "true" | "on"));
    Use { first_row: on("firstRow", 0x20), last_row: on("lastRow", 0x40), first_col: on("firstColumn", 0x80), last_col: on("lastColumn", 0x100), rows: !on("noHBand", 0x200), cols: !on("noVBand", 0x400) }
}

/// Parts of the style that apply to this cell, from the weakest to the strongest.
pub fn parts(u: Use, row: usize, col: usize, rows: usize, cols: usize) -> Vec<&'static str> {
    let mut l = vec!["wholeTable"];
    if u.cols { l.push(if (col + usize::from(!u.first_col)) % 2 == 1 { "band1Vert" } else { "band2Vert" }) }
    if u.rows { l.push(if (row + usize::from(!u.first_row)) % 2 == 1 { "band1Horz" } else { "band2Horz" }) }
    if u.last_col && col + 1 == cols { l.push("lastCol") }
    if u.first_col && col == 0 { l.push("firstCol") }
    if u.last_row && row + 1 == rows && rows > 1 { l.push("lastRow") }
    if u.first_row && row == 0 { l.push("firstRow") }
    l
}

/// Place of a cell in the grid.
pub struct Spot { pub row: usize, pub col: usize, pub cols: usize, pub rows: usize, pub own: Edges }

/// Lines of the grid. `None`: inside a merged cell, whatever.
struct Grid { across: Vec<Vec<Option<Line>>>, down: Vec<Vec<Option<Line>>> }

impl Grid {
    /// Borders around and inside a group of cells.
    fn paint(&mut self, (r0, r1): (usize, usize), (c0, c1): (usize, usize), e: &Edges) {
        for r in r0..=r1 {
            let side = if r == r0 { &e[0] } else if r == r1 { &e[2] } else { &e[4] };
            if let Some(l) = side { for c in c0..c1 { self.across[r][c] = Some(l.clone()) } }
        }
        for c in c0..=c1 {
            let side = if c == c0 { &e[3] } else if c == c1 { &e[1] } else { &e[5] };
            if let Some(l) = side { for r in r0..r1 { self.down[r][c] = Some(l.clone()) } }
        }
    }
}

/// Writes the borders into the table: a single stroke, whole lines, or cell by cell when nothing is regular.
pub fn borders(tab: &mut Table, spots: &[Vec<Spot>], whole: &Edges, parts: &HashMap<String, Part>, u: Use) {
    let (rows, cols) = (tab.rows.len(), tab.widths.len());
    if rows == 0 || cols == 0 || rows * cols > 20_000 { return }
    let mut g = Grid { across: vec![vec![Some(None); cols]; rows + 1], down: vec![vec![Some(None); cols + 1]; rows] };
    g.paint((0, rows), (0, cols), whole);
    let part = |k: &str| parts.get(k).map(|p| &p.edges);
    let (top, bottom) = (usize::from(u.first_row), rows - usize::from(u.last_row && rows > 1));
    if u.rows { for r in top..bottom { if let Some(e) = part(if (r - top) % 2 == 0 { "band1Horz" } else { "band2Horz" }) { g.paint((r, r + 1), (0, cols), e) } } }
    if let Some(e) = part("lastCol").filter(|_| u.last_col) { g.paint((0, rows), (cols - 1, cols), e) }
    if let Some(e) = part("firstCol").filter(|_| u.first_col) { g.paint((0, rows), (0, 1), e) }
    if let Some(e) = part("lastRow").filter(|_| u.last_row && rows > 1) { g.paint((rows - 1, rows), (0, cols), e) }
    if let Some(e) = part("firstRow").filter(|_| u.first_row) { g.paint((0, 1), (0, cols), e) }
    // The cells' own borders: a line on one side wins over "no line" on the other.
    for lines in [false, true] {
        for s in spots.iter().flatten() {
            let e: Edges = std::array::from_fn(|k| s.own[k].clone().filter(|l| k < 4 && l.is_some() == lines));
            g.paint((s.row, (s.row + s.rows).min(rows)), (s.col, (s.col + s.cols).min(cols)), &e);
        }
    }
    for s in spots.iter().flatten() {
        let (r1, c1) = ((s.row + s.rows).min(rows), (s.col + s.cols).min(cols));
        for r in s.row + 1..r1 { for c in s.col..c1 { g.across[r][c] = None } }
        for r in s.row..r1 { for c in s.col + 1..c1 { g.down[r][c] = None } }
    }
    let one = |mut l: Box<dyn Iterator<Item = &Option<Line>> + '_>| -> Option<Line> {
        let mut seen: Option<&Line> = None;
        l.by_ref().flatten().all(|x| seen.replace(x).is_none_or(|s| s == x)).then(|| seen.cloned().flatten())
    };
    if let Some(l) = one(Box::new(g.across.iter().flatten().chain(g.down.iter().flatten()))) {
        tab.borders = l.is_some();
        tab.stroke = l.filter(|l| *l != (0.5, "000000".into())).map(|l| stroke(&l));
        return;
    }
    let across: Option<Vec<Line>> = g.across.iter().map(|r| one(Box::new(r.iter()))).collect();
    let down: Option<Vec<Line>> = (0..=cols).map(|c| one(Box::new(g.down.iter().map(move |r| &r[c])))).collect();
    tab.borders = true;
    if let (Some(h), Some(v)) = (across, down) {
        let same = |l: &[Line]| l.iter().all(|x| *x == l[0]);
        let (inside_h, inside_v) = (&h[1..rows], &v[1..cols]);
        let code = |l: &Line| l.as_ref().map_or("none".into(), stroke);
        if same(&h) && same(&v) {
            tab.stroke = Some(format!("(x: {}, y: {})", code(&v[0]), code(&h[0])));
            return;
        }
        tab.stroke = Some("none".into());
        // Same line between all the rows of a long table: said once.
        let mut done = false;
        if rows > 3 && same(inside_h) && inside_h[0].is_some() && (cols < 2 || same(inside_v)) && v[0].is_none() && v[cols].is_none() && (cols < 2 || inside_v[0].is_none()) {
            tab.stroke = Some(format!("(_, y) => if y > 0 {{ (top: {}) }}", code(&inside_h[0])));
            done = true;
        }
        for (y, l) in h.iter().enumerate() { if let Some(l) = l.as_ref().filter(|_| !done || y == 0 || y == rows) { tab.rules.push(format!("table.hline(y: {y}, stroke: {})", stroke(l))) } }
        for (x, l) in v.iter().enumerate() { if let Some(l) = l { tab.rules.push(format!("table.vline(x: {x}, stroke: {})", stroke(l))) } }
        return;
    }
    tab.stroke = Some("none".into());
    for s in spots.iter().flatten() {
        let (r1, c1) = ((s.row + s.rows).min(rows), (s.col + s.cols).min(cols));
        let first = |l: &Option<Line>| l.clone().flatten();
        let sides = [first(&g.across[s.row][s.col]), first(&g.down[s.row][c1]), first(&g.across[r1][s.col]), first(&g.down[s.row][s.col])];
        let k = spots[s.row].iter().position(|x| x.col == s.col).unwrap_or(0);
        if let Some(c) = tab.rows[s.row].get_mut(k) { c.stroke = frame(&sides) }
    }
}
