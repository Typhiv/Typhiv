//! Drawings and tables of a page → real PowerPoint shapes and tables.
use typst::foundations::StyleChain;
use typst::layout::Transform;
use typst::model::TableCell;
use typst::visualize::{CurveItem, Geometry, Gradient, Paint, Shape};

/// Change of coordinate system: x' = a x + c y + e; y' = b x + d y + f (in points).
#[derive(Clone, Copy, Debug)]
pub struct Map(pub [f64; 6]);
impl Map {
    pub const ONE: Map = Map([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
    pub fn at(&self, x: f64, y: f64) -> (f64, f64) { let m = self.0; (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]) }
    pub fn moved(&self, x: f64, y: f64) -> Map { let (e, f) = self.at(x, y); let m = self.0; Map([m[0], m[1], m[2], m[3], e, f]) }
    pub fn then(&self, t: &Transform) -> Map {
        let (m, n) = (self.0, [t.sx.get(), t.ky.get(), t.kx.get(), t.sy.get()]);
        let (e, f) = self.at(t.tx.to_pt(), t.ty.to_pt());
        Map([m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], e, f])
    }
    fn scale(&self) -> f64 { let m = self.0; (m[0] * m[3] - m[1] * m[2]).abs().sqrt() }
}

#[derive(Clone, Debug, PartialEq)]
enum Seg { Move(f64, f64), Line(f64, f64), Cubic([f64; 6]), Close }

#[derive(Clone, Debug)]
pub struct Draw { segs: Vec<Seg>, pub bbox: [f64; 4], pub fill: Option<String>, line: Option<String>, width: f64, solid: Option<String> }

fn colour(c: &typst::visualize::Color) -> (String, String) {
    let (r, g, b, a) = c.to_rgb().into_format::<u8, f32>().into_components();
    let hex = format!("{r:02X}{g:02X}{b:02X}");
    let alpha = if a < 0.995 { format!("<a:alpha val=\"{}\"/>", (a as f64 * 100_000.0) as i64) } else { String::new() };
    (hex.clone(), format!("<a:srgbClr val=\"{hex}\">{alpha}</a:srgbClr>"))
}

fn paint(p: &Paint) -> Option<String> {
    match p {
        Paint::Solid(c) => Some(format!("<a:solidFill>{}</a:solidFill>", colour(c).1)),
        Paint::Gradient(Gradient::Linear(g)) if g.stops.len() >= 2 && g.stops.len() <= 20 => {
            let stops: String = g.stops.iter().map(|(c, r)| format!("<a:gs pos=\"{}\">{}</a:gs>", (r.get().clamp(0.0, 1.0) * 100_000.0) as i64, colour(c).1)).collect();
            Some(format!("<a:gradFill rotWithShape=\"1\"><a:gsLst>{stops}</a:gsLst><a:lin ang=\"{}\" scaled=\"0\"/></a:gradFill>", (g.angle.to_deg().rem_euclid(360.0) * 60_000.0) as i64))
        }
        _ => None,
    }
}

/// `None`: PowerPoint cannot do it (pattern, radial gradient…), the drawing stays in the background image.
pub fn draw(s: &Shape, m: Map, k: f64) -> Option<Draw> {
    let fill = match &s.fill { None => None, Some(p) => Some(paint(p)?) };
    let solid = match &s.fill { Some(Paint::Solid(c)) => Some(colour(c).0), _ => None };
    let mut width = 0.0;
    let line = match &s.stroke {
        None => None,
        Some(l) if l.thickness.to_pt() <= 0.0 => None,
        Some(l) => {
            width = l.thickness.to_pt() * m.scale();
            let dash = match &l.dash {
                Some(d) if !d.array.is_empty() => {
                    let on = d.array[0].to_pt() / l.thickness.to_pt();
                    if d.array.len() > 2 { "<a:prstDash val=\"dashDot\"/>" } else if on < 1.6 { "<a:prstDash val=\"sysDot\"/>" } else if on < 3.6 { "<a:prstDash val=\"sysDash\"/>" } else { "<a:prstDash val=\"dash\"/>" }
                }
                _ => "",
            };
            let cap = match l.cap { typst::visualize::LineCap::Round => " cap=\"rnd\"", typst::visualize::LineCap::Square => " cap=\"sq\"", _ => "" };
            let join = match l.join { typst::visualize::LineJoin::Round => "<a:round/>", typst::visualize::LineJoin::Bevel => "<a:bevel/>", _ => "<a:miter lim=\"800000\"/>" };
            Some(format!("<a:ln w=\"{}\"{cap}>{}{dash}{join}</a:ln>", (width * k * 12700.0).round() as i64, paint(&l.paint)?))
        }
    };
    let p = |q: &typst::layout::Point| m.at(q.x.to_pt(), q.y.to_pt());
    let mut segs = vec![];
    match &s.geometry {
        Geometry::Line(to) => { let (a, b) = (m.at(0.0, 0.0), p(to)); segs = vec![Seg::Move(a.0, a.1), Seg::Line(b.0, b.1)] }
        Geometry::Rect(z) => {
            let (w, h) = (z.x.to_pt(), z.y.to_pt());
            for (i, (x, y)) in [(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)].into_iter().enumerate() { let q = m.at(x, y); segs.push(if i == 0 { Seg::Move(q.0, q.1) } else { Seg::Line(q.0, q.1) }) }
            segs.push(Seg::Close);
        }
        Geometry::Curve(c) => for i in &c.0 {
            segs.push(match i {
                CurveItem::Move(a) => { let a = p(a); Seg::Move(a.0, a.1) }
                CurveItem::Line(a) => { let a = p(a); Seg::Line(a.0, a.1) }
                CurveItem::Cubic(a, b, c) => { let (a, b, c) = (p(a), p(b), p(c)); Seg::Cubic([a.0, a.1, b.0, b.1, c.0, c.1]) }
                CurveItem::Close => Seg::Close,
            })
        },
    }
    if segs.len() > 400 { return None }
    let mut b = [f64::MAX, f64::MAX, f64::MIN, f64::MIN];
    for (x, y) in ends(&segs).into_iter().chain(segs.iter().flat_map(|s| if let Seg::Cubic(c) = s { vec![(c[0], c[1]), (c[2], c[3])] } else { vec![] })) { b = [b[0].min(x), b[1].min(y), b[2].max(x), b[3].max(y)] }
    if b[0] > b[2] || b.iter().any(|v| !v.is_finite()) { return None }
    Some(Draw { segs, bbox: b, fill, line, width, solid })
}

/// Row of dots (table of contents): a real dotted line rather than hundreds of points.
pub fn leader(x0: f64, x1: f64, y: f64, size: f64, color: &str, k: f64) -> Draw {
    let width = size * 0.09;
    Draw { segs: vec![Seg::Move(x0, y), Seg::Line(x1, y)], bbox: [x0, y, x1, y], fill: None, line: Some(format!("<a:ln w=\"{}\"><a:solidFill><a:srgbClr val=\"{color}\"/></a:solidFill><a:prstDash val=\"sysDot\"/><a:round/></a:ln>", (width * k * 12700.0).round() as i64)), width, solid: None }
}

fn ends(segs: &[Seg]) -> Vec<(f64, f64)> {
    segs.iter().filter_map(|s| match s { Seg::Move(x, y) | Seg::Line(x, y) => Some((*x, *y)), Seg::Cubic(c) => Some((c[4], c[5])), Seg::Close => None }).collect()
}

const E: f64 = 0.05;
impl Draw {
    pub fn invisible(&self) -> bool { self.fill.is_none() && self.line.is_none() }
    /// Straight line: (start, end).
    pub fn straight(&self) -> Option<((f64, f64), (f64, f64))> {
        match self.segs[..] { [Seg::Move(a, b), Seg::Line(c, d)] | [Seg::Move(a, b), Seg::Line(c, d), Seg::Close] => Some(((a, b), (c, d))), _ => None }
    }
    /// Rectangle, rounded rectangle or ellipse: the shape keeps its handles in PowerPoint.
    pub fn preset(&self) -> Option<(&'static str, String)> {
        let [l, t, r, b] = self.bbox;
        let (w, h) = (r - l, b - t);
        if w < 0.01 || h < 0.01 || self.segs.iter().filter(|s| matches!(s, Seg::Move(..))).count() != 1 { return None }
        let mut v = ends(&self.segs);
        if v.len() > 1 && (v[0].0 - v[v.len() - 1].0).abs() < E && (v[0].1 - v[v.len() - 1].1).abs() < E { v.pop(); }
        let round = self.segs.iter().filter(|s| matches!(s, Seg::Cubic(_))).count();
        let near = |a: f64, b: f64| (a - b).abs() < E;
        if round == 0 {
            let corner = |x: f64, y: f64| v.iter().filter(|p| near(p.0, x) && near(p.1, y)).count() == 1;
            return (v.len() == 4 && corner(l, t) && corner(r, t) && corner(r, b) && corner(l, b)).then(|| ("rect", String::new()));
        }
        if round != 4 || !v.iter().all(|p| near(p.0, l) || near(p.0, r) || near(p.1, t) || near(p.1, b)) { return None }
        let (mx, my) = ((l + r) / 2.0, (t + b) / 2.0);
        if v.len() == 4 && v.iter().all(|p| near(p.0, mx) || near(p.1, my)) { return Some(("ellipse", String::new())) }
        let far = |a: f64, side: f64| (a - side).abs();
        let on = |side: f64, horizontal: bool| v.iter().filter(|p| near(if horizontal { p.1 } else { p.0 }, side)).map(|p| if horizontal { p.0 } else { p.1 }).fold((f64::MAX, f64::MIN), |a, x| (a.0.min(x), a.1.max(x)));
        let radii = [far(on(t, true).0, l), far(on(t, true).1, r), far(on(b, true).0, l), far(on(b, true).1, r), far(on(l, false).0, t), far(on(l, false).1, b), far(on(r, false).0, t), far(on(r, false).1, b)];
        let q = radii[0];
        (q > 0.0 && q <= w.min(h) / 2.0 + E && radii.iter().all(|x| (x - q).abs() < 0.1)).then(|| ("roundRect", format!("<a:gd name=\"adj\" fmla=\"val {}\"/>", (q / w.min(h) * 100_000.0) as i64)))
    }
    pub fn paints(&self) -> String { format!("{}{}", self.fill.as_deref().unwrap_or("<a:noFill/>"), self.line.as_deref().unwrap_or("<a:ln><a:noFill/></a:ln>")) }
    /// Arrowhead placed at the end of a line: the two become a real arrow.
    pub fn tip(&mut self, t: &Draw) -> bool {
        let (Some((a, b)), Some(ink)) = (self.straight(), t.solid.as_ref()) else { return false };
        let mut v = ends(&t.segs);
        if v.len() == 4 && (v[0].0 - v[3].0).hypot(v[0].1 - v[3].1) < E { v.pop(); }
        if v.len() != 3 || t.line.is_some() || !self.line.as_ref().is_some_and(|l| l.contains(ink.as_str())) || self.width < 0.01 { return false }
        let len = (b.0 - a.0).hypot(b.1 - a.1);
        let (ux, uy) = ((b.0 - a.0) / len.max(0.01), (b.1 - a.1) / len.max(0.01));
        for (p, k, name) in [(b, 1.0, "tailEnd"), (a, -1.0, "headEnd")] {
            // The farthest vertex, in line with the stroke; the base touches the stroke.
            let along = |q: &(f64, f64)| k * ((q.0 - p.0) * ux + (q.1 - p.1) * uy);
            let Some(top) = v.iter().copied().max_by(|x, y| along(x).total_cmp(&along(y))) else { return false };
            let far = along(&top);
            let side = ((top.0 - p.0) * uy - (top.1 - p.1) * ux).abs();
            let base = v.iter().map(along).fold(f64::MAX, f64::min);
            if side < 0.3 && far > -0.1 && far < 12.0 * self.width.max(1.0) && base.abs() < 0.5 * (far - base) {
                let l = self.line.take().unwrap();
                if l.contains(name) { self.line = Some(l); return false }
                let mark = format!("<a:{name} type=\"triangle\"/>");
                self.line = Some(if name == "headEnd" { match l.find("<a:tailEnd") { Some(i) => format!("{}{mark}{}", &l[..i], &l[i..]), None => l.replace("</a:ln>", &format!("{mark}</a:ln>")) } } else { l.replace("</a:ln>", &format!("{mark}</a:ln>")) });
                self.segs = if k > 0.0 { vec![Seg::Move(a.0, a.1), Seg::Line(top.0, top.1)] } else { vec![Seg::Move(top.0, top.1), Seg::Line(b.0, b.1)] };
                let (p, q) = self.straight().unwrap().to_owned();
                self.bbox = [p.0.min(q.0), p.1.min(q.1), p.0.max(q.0), p.1.max(q.1)];
                return true;
            }
        }
        false
    }
    pub fn line(&self) -> Option<&str> { self.line.as_deref() }
    /// Freeform drawing: the same curve, each point of which stays editable ("Edit Points").
    pub fn free(&self) -> String {
        let [l, t, r, b] = self.bbox;
        let e = |v: f64| (v * 12700.0).round() as i64;
        let pt = |x: f64, y: f64| format!("<a:pt x=\"{}\" y=\"{}\"/>", e(x - l), e(y - t));
        let path: String = self.segs.iter().map(|s| match s {
            Seg::Move(x, y) => format!("<a:moveTo>{}</a:moveTo>", pt(*x, *y)),
            Seg::Line(x, y) => format!("<a:lnTo>{}</a:lnTo>", pt(*x, *y)),
            Seg::Cubic(c) => format!("<a:cubicBezTo>{}{}{}</a:cubicBezTo>", pt(c[0], c[1]), pt(c[2], c[3]), pt(c[4], c[5])),
            Seg::Close => "<a:close/>".into(),
        }).collect();
        format!("<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l=\"0\" t=\"0\" r=\"r\" b=\"b\"/><a:pathLst><a:path w=\"{}\" h=\"{}\">{path}</a:path></a:pathLst></a:custGeom>", e(r - l).max(1), e(b - t).max(1))
    }
}

/// Table cell, found thanks to the tags Typst leaves in the page.
#[derive(Clone, Debug)]
pub struct Spot { pub table: usize, pub x: f64, pub y: f64, pub col: usize, pub row: usize, pub cols: usize, pub rows: usize }

pub fn spot(c: &TableCell, table: usize, x: f64, y: f64) -> Option<Spot> {
    let s = StyleChain::default();
    let n = |v: typst::foundations::Smart<usize>| v.custom();
    Some(Spot { table, x, y, col: n(c.x.get(s))?, row: n(c.y.get(s))?, cols: c.colspan.get(s).get(), rows: c.rowspan.get(s).get() })
}

/// Table grid: column and row edges (in points), and the cell at each position.
pub struct Grid { pub xs: Vec<f64>, pub ys: Vec<f64>, pub cells: Vec<Spot> }

/// `None`: incomplete grid (cell cut by the page, columns without tags…), the table stays as text boxes.
pub fn grid(spots: &[Spot], right: f64, bottom: f64) -> Option<Grid> {
    let (c0, r0) = (spots.iter().map(|s| s.col).min()?, spots.iter().map(|s| s.row).min()?);
    let (nc, nr) = (spots.iter().map(|s| s.col + s.cols).max()? - c0, spots.iter().map(|s| s.row + s.rows).max()? - r0);
    if nc * nr > 600 || nc * nr < 2 { return None }
    let edge = |n: usize, of: &dyn Fn(&Spot) -> Option<(usize, f64)>, end: f64| -> Option<Vec<f64>> {
        let mut v: Vec<f64> = (0..n).map(|k| spots.iter().filter_map(of).find(|p| p.0 == k).map(|p| p.1)).collect::<Option<_>>()?;
        v.push(end);
        v.windows(2).all(|w| w[1] > w[0] + 0.5).then_some(v)
    };
    let xs = edge(nc, &|s| Some((s.col - c0, s.x)), right)?;
    let ys = edge(nr, &|s| Some((s.row - r0, s.y)), bottom)?;
    let mut seen = vec![false; nc * nr];
    let mut cells = vec![];
    for s in spots {
        let s = Spot { col: s.col - c0, row: s.row - r0, ..s.clone() };
        if (s.x - xs[s.col]).abs() > 0.5 || (s.y - ys[s.row]).abs() > 0.5 { return None }
        for r in s.row..s.row + s.rows { for c in s.col..s.col + s.cols { if std::mem::replace(&mut seen[r * nc + c], true) { return None } } }
        cells.push(s);
    }
    seen.iter().all(|s| *s).then_some(Grid { xs, ys, cells })
}
