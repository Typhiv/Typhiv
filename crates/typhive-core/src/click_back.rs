//! Clic dans l'aperçu : remonter jusqu'à l'endroit où l'utilisateur a écrit ce qu'il voit.
//!
//! Typst indique l'endroit qui a *dessiné* le texte. Quand c'est l'intérieur d'une fonction (`#let chant(…) = …`), ce
//! n'est pas là qu'on veut corriger des paroles. Typst ne garde pas la suite des appels : on la retrouve en cherchant
//! 1. où le texte affiché (ou le nom de l'image) est écrit dans le projet ;
//! 2. sinon, où la fonction ou la variable est utilisée ;
//!
//! et, s'il y a plusieurs endroits, celui dont les voisins à l'écran sont aussi ses voisins dans le code.
//! En cas de doute, rien n'est deviné : plusieurs endroits sont rendus, ou aucun (le clic fait alors comme avant).

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use typst::foundations::Bytes;
use typst::layout::{Frame, FrameItem, Point};
use typst::visualize::{FillRule, ImageKind};
use typst::World;
use typst_syntax::{FileId, LinkedNode, Side, Source, Span, SyntaxKind, SyntaxNode};

use crate::world::{file_label, ProjectWorld};

/// Un endroit du projet : fichier et position en octets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Place {
    pub file: FileId,
    pub offset: usize,
}

/// Au-delà, choisir dans une liste n'aide plus.
const MAX_CHOICES: usize = 12;
/// Voisins regardés de chaque côté, sur la page.
const NEIGHBOURS: usize = 8;
/// Distance (en octets) à partir de laquelle deux endroits n'ont plus rien à voir.
const FAR: usize = 20_000;
/// Un mot présent partout ne renseigne sur rien : on arrête de compter.
const MAX_FOUND: usize = 3000;

/// Ce qui est dessiné sur la page, dans l'ordre.
struct Shown {
    text: String,
    image: Option<Bytes>,
    span: Span,
    /// Sous le clic : position (en octets) du caractère touché dans `text`.
    hit: Option<usize>,
}

/// `jump` : l'endroit donné par Typst. Liste vide : rien de mieux à proposer que cet endroit.
pub(crate) fn climb(world: &ProjectWorld, page: &Frame, click: Point, jump: Option<Place>) -> Vec<Place> {
    let texts = Texts::of(world);
    let inside = match jump {
        Some(at) => match texts.enclosing(at) {
            // Écrit directement dans le document : c'est déjà le bon endroit.
            None if texts.get(at.file).is_some() => return vec![],
            found => found,
        },
        None => None,
    };
    let mut shown = vec![];
    collect(page, Some(click), &mut shown);
    // Le dernier dessiné est au-dessus. Si Typst a désigné autre chose (un fond, un trait), son texte n'est pas en cause.
    let hit = shown.iter().rposition(|s| s.hit.is_some()).filter(|&i| match jump {
        Some(at) => texts.at_span(world, shown[i].span).is_some_and(|(id, r)| id == at.file && r.start <= at.offset && at.offset <= r.end),
        None => true,
    });
    let near = hit.map(|i| texts.neighbours(world, &shown, i)).unwrap_or_default();

    if let Some(i) = hit {
        let item = &shown[i];
        let (written, sure) = match &item.image {
            Some(data) => (texts.image_places(world, data), true),
            None => texts.text_places(&item.text, item.hit.unwrap_or(0)),
        };
        // Un texte très court (« 1. », « A1 ») se trouve n'importe où : il faut que les voisins le confirment.
        let best = choose(written, &near, sure);
        if !best.is_empty() {
            return best;
        }
    }
    if let (Some(at), Some(Some(name))) = (jump, inside) {
        return choose(texts.uses(&name, at.file), &near, true);
    }
    vec![]
}

fn collect(frame: &Frame, click: Option<Point>, out: &mut Vec<Shown>) {
    for (pos, item) in frame.items() {
        let at = click.map(|c| c - *pos);
        match item {
            FrameItem::Group(g) => {
                let inner = at
                    .filter(|p| g.clip.as_ref().is_none_or(|clip| clip.contains(FillRule::NonZero, *p)))
                    .and_then(|p| Some(p.transform_inf(g.transform.invert()?)));
                collect(&g.frame, inner, out);
            }
            FrameItem::Text(t) => {
                let mut hit = None;
                let mut span = t.glyphs.first().map_or(Span::detached(), |g| g.span.0);
                if let Some(p) = at.filter(|p| p.y.to_pt() <= 0.0 && p.y >= -t.size) {
                    let mut x = 0.0;
                    for g in &t.glyphs {
                        let w = g.x_advance.at(t.size).to_pt();
                        if p.x.to_pt() >= x && p.x.to_pt() <= x + w {
                            hit = Some(g.range().start);
                            span = g.span.0;
                            break;
                        }
                        x += w;
                    }
                }
                out.push(Shown { text: t.text.to_string(), image: None, span, hit });
            }
            FrameItem::Image(image, size, span) => {
                let over = at.is_some_and(|p| p.x.to_pt() >= 0.0 && p.y.to_pt() >= 0.0 && p.x <= size.x && p.y <= size.y);
                let data = match image.kind() {
                    ImageKind::Raster(r) => Some(r.data().clone()),
                    ImageKind::Svg(s) => Some(s.data().clone()),
                    ImageKind::Pdf(_) => None,
                };
                out.push(Shown { text: String::new(), image: data, span: *span, hit: over.then_some(0) });
            }
            _ => {}
        }
    }
}

/// Les fichiers `.typ` du projet lus par le document.
struct Texts {
    sources: Vec<Source>,
    plain: Vec<(String, Vec<u32>)>,
}

impl Texts {
    fn of(world: &ProjectWorld) -> Self {
        let sources: Vec<Source> = world
            .read_files()
            .iter()
            .filter(|f| f.ends_with(".typ"))
            .filter_map(|f| world.source(world.project_file(f)?).ok())
            .collect();
        let plain = sources.iter().map(|s| simplify(s.text(), false)).collect();
        Self { sources, plain }
    }

    fn get(&self, id: FileId) -> Option<&Source> {
        self.sources.iter().find(|s| s.id() == id)
    }

    /// Fichier et étendue du code qui a produit un élément de la page.
    fn at_span(&self, world: &ProjectWorld, span: Span) -> Option<(FileId, Range<usize>)> {
        let id = span.id()?;
        Some((id, world.source(id).ok()?.find(span)?.range()))
    }

    /// `None` : l'endroit est dans le document lui-même. `Some(nom)` : dans la définition `#let nom` (sans nom si elle en
    /// définit plusieurs à la fois).
    fn enclosing(&self, at: Place) -> Option<Option<String>> {
        let leaf = LinkedNode::new(self.get(at.file)?.root()).leaf_at(at.offset, Side::After)?;
        enclosing_let(&leaf)
    }

    /// Endroits où ce texte est écrit (hors commentaires et noms). Écrit dans un `#let` : là où ce `#let` est utilisé.
    fn find(&self, needle: &str, lower: bool, strings_only: bool) -> Vec<(Place, Option<String>)> {
        let mut out = vec![];
        if needle.is_empty() {
            return out;
        }
        for (i, source) in self.sources.iter().enumerate() {
            let lowered;
            let (text, map) = if lower {
                lowered = simplify(source.text(), true);
                &lowered
            } else {
                &self.plain[i]
            };
            let root = LinkedNode::new(source.root());
            for (at, _) in text.match_indices(needle) {
                let offset = map[at] as usize;
                let Some(leaf) = root.leaf_at(offset, Side::After) else { continue };
                let kind = leaf.kind();
                let named = matches!(kind, SyntaxKind::LineComment | SyntaxKind::BlockComment | SyntaxKind::Ident | SyntaxKind::MathIdent) || kind.is_keyword();
                if named || (strings_only && kind != SyntaxKind::Str) {
                    continue;
                }
                match enclosing_let(&leaf) {
                    None => out.push((Place { file: source.id(), offset }, None)),
                    Some(Some(name)) => out.push((Place { file: source.id(), offset }, Some(name))),
                    Some(None) => {}
                }
                if out.len() >= MAX_FOUND {
                    return out;
                }
            }
        }
        out
    }

    /// Remplace ce qui est écrit dans un `#let` par les endroits où ce `#let` est utilisé.
    fn follow(&self, found: Vec<(Place, Option<String>)>) -> Vec<Place> {
        let mut out = vec![];
        let mut seen = HashSet::new();
        for (place, name) in found {
            match name {
                None => out.push(place),
                Some(name) => self.uses_from(&name, place.file, &mut seen, &mut out),
            }
        }
        out
    }

    /// Endroits du texte affiché, au caractère cliqué, et si le texte est assez long pour être reconnu sans ses voisins.
    fn text_places(&self, text: &str, hit: usize) -> (Vec<Place>, bool) {
        let clean = simplify(text, false).0;
        let needle = clean.trim();
        let letters = needle.chars().filter(|c| c.is_alphanumeric()).count();
        if letters < 2 {
            return (vec![], false);
        }
        let mut found = self.find(needle, false, false);
        if found.is_empty() {
            // Mot coupé en fin de ligne, puis titre mis en majuscules par la mise en page.
            let shorter = needle.trim_end_matches(['-', '\u{ad}', '\u{2010}']);
            if shorter.len() < needle.len() {
                found = self.find(shorter, false, false);
            }
        }
        if found.is_empty() {
            found = self.find(simplify(needle, true).0.trim(), true, false);
        }
        // Du début du passage au caractère cliqué.
        let lead = clean.len() - clean.trim_start().len();
        let before = simplify(text.get(..hit).unwrap_or(""), false).0.len().saturating_sub(lead);
        for (place, name) in &mut found {
            if name.is_none() {
                if let Some(s) = self.get(place.file) {
                    let moved = (place.offset + before).min(s.text().len());
                    if s.text().is_char_boundary(moved) && !s.text()[place.offset..moved].contains('\n') {
                        place.offset = moved;
                    }
                }
            }
        }
        (self.follow(found), letters >= 4)
    }

    /// Endroits où le nom de cette image est écrit.
    fn image_places(&self, world: &ProjectWorld, data: &Bytes) -> Vec<Place> {
        let mut out = vec![];
        for file in world.read_files() {
            let Some(id) = world.project_file(&file).filter(|_| !file.ends_with(".typ")) else { continue };
            if !world.file(id).is_ok_and(|b| b.len() == data.len() && b == *data) {
                continue;
            }
            let name = file.rsplit('/').next().unwrap_or(&file);
            let mut found = self.find(name, false, true);
            if found.is_empty() {
                // `photo("montagne")`, dont la fonction ajoute « .jpg ».
                let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
                found = self.find(&format!("\"{stem}\""), false, true);
            }
            out.extend(self.follow(found));
        }
        out
    }

    /// Endroits où une fonction ou une variable est utilisée dans le document, en remontant par les autres `#let`.
    fn uses(&self, name: &str, defined_in: FileId) -> Vec<Place> {
        let mut out = vec![];
        self.uses_from(name, defined_in, &mut HashSet::new(), &mut out);
        out
    }

    fn uses_from(&self, name: &str, defined_in: FileId, seen: &mut HashSet<(FileId, String)>, out: &mut Vec<Place>) {
        if !seen.insert((defined_in, name.to_string())) {
            return;
        }
        let label = file_label(defined_in);
        let module = label.rsplit('/').next().unwrap_or(&label).trim_end_matches(".typ");
        for source in &self.sources {
            if !source.text().contains(name) {
                continue;
            }
            let mut found = vec![];
            let mut other = false;
            walk(&LinkedNode::new(source.root()), &mut |leaf| {
                if !matches!(leaf.kind(), SyntaxKind::Ident | SyntaxKind::MathIdent) || leaf.leaf_text() != name {
                    return;
                }
                match role(leaf, module) {
                    Role::Use => found.push(leaf.clone()),
                    Role::Definition => other |= source.id() != defined_in,
                    Role::Other => {}
                }
            });
            if other {
                continue; // le même nom, défini autrement dans ce fichier
            }
            for leaf in found {
                if out.len() >= MAX_FOUND {
                    return;
                }
                match enclosing_let(&leaf) {
                    None => out.push(Place { file: source.id(), offset: leaf.offset() }),
                    Some(Some(outer)) => self.uses_from(&outer, source.id(), seen, out),
                    Some(None) => {}
                }
            }
        }
    }

    /// Ce qui entoure le clic sur la page, avec les endroits du projet où c'est écrit.
    fn neighbours(&self, world: &ProjectWorld, shown: &[Shown], hit: usize) -> Vec<Neighbour> {
        let same = &shown[hit].text;
        let mut out = vec![];
        for before in [true, false] {
            let items: Box<dyn Iterator<Item = &Shown>> = if before { Box::new(shown[..hit].iter().rev()) } else { Box::new(shown[hit + 1..].iter()) };
            let useful = items.filter(|s| s.text != *same && s.text.chars().filter(|c| c.is_alphanumeric()).count() >= 4);
            for (rank, s) in useful.take(NEIGHBOURS).enumerate() {
                let mut places: Vec<Place> = self.find(simplify(&s.text, false).0.trim(), false, false).into_iter().filter(|(_, n)| n.is_none()).map(|(p, _)| p).collect();
                if let Some((file, r)) = self.at_span(world, s.span) {
                    let at = Place { file, offset: r.start };
                    if self.get(file).is_some() && self.enclosing(at).is_none() {
                        places.push(at);
                    }
                }
                if places.is_empty() {
                    continue;
                }
                let mut by_file: HashMap<FileId, Vec<usize>> = HashMap::new();
                for p in places {
                    by_file.entry(p.file).or_default().push(p.offset);
                }
                out.push(Neighbour { before, weight: 1.0 / (1.0 + rank as f64), by_file });
            }
        }
        out
    }
}

struct Neighbour {
    before: bool,
    weight: f64,
    by_file: HashMap<FileId, Vec<usize>>,
}

/// L'endroit le mieux entouré ; plusieurs s'ils se valent ; aucun s'il y en a trop, ou si `sure` est faux et que rien ne le confirme.
fn choose(mut places: Vec<Place>, near: &[Neighbour], sure: bool) -> Vec<Place> {
    places.sort_by_cached_key(|p| (file_label(p.file), p.offset));
    places.dedup();
    let nothing: f64 = near.iter().map(|n| n.weight * FAR as f64).sum();
    let cost = |p: &Place| -> f64 {
        near.iter()
            .map(|n| {
                let d = n.by_file.get(&p.file).and_then(|all| all.iter().map(|&o| {
                    let wrong_side = if n.before { o > p.offset } else { o < p.offset };
                    let d = o.abs_diff(p.offset);
                    if wrong_side { d * 2 + 60 } else { d }
                }).min());
                n.weight * d.unwrap_or(FAR).min(FAR) as f64
            })
            .sum()
    };
    let mut ranked: Vec<(f64, Place)> = places.into_iter().map(|p| (cost(&p), p)).collect();
    ranked.sort_by(|a, b| a.0.total_cmp(&b.0));
    let Some(&(first, best)) = ranked.first() else { return vec![] };
    let confirmed = first < nothing * 0.9;
    if !confirmed && !sure {
        return vec![];
    }
    let tied: Vec<Place> = ranked.iter().take_while(|(c, _)| *c <= first * 1.02 + 0.5).map(|(_, p)| *p).collect();
    match tied.len() {
        1 => vec![best],
        n if n <= MAX_CHOICES => tied,
        _ => vec![],
    }
}

/// Même texte à l'écran et dans le code : apostrophes et guillemets typographiques, espaces insécables, retours à la ligne.
/// Avec, pour chaque octet du résultat, sa position dans le texte d'origine.
fn simplify(text: &str, lower: bool) -> (String, Vec<u32>) {
    let mut out = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    let mut push = |s: &str, at: usize, out: &mut String| {
        out.push_str(s);
        map.extend(std::iter::repeat_n(at as u32, s.len()));
    };
    let mut buf = [0u8; 4];
    for (at, c) in text.char_indices() {
        match c {
            c if c.is_whitespace() => {
                if !out.ends_with(' ') {
                    push(" ", at, &mut out);
                }
            }
            '\u{2018}' | '\u{2019}' => push("'", at, &mut out),
            '\u{201c}' | '\u{201d}' | '\u{201e}' => push("\"", at, &mut out),
            '\u{2026}' => push("...", at, &mut out),
            c if lower => {
                for l in c.to_lowercase() {
                    push(l.encode_utf8(&mut buf), at, &mut out);
                }
            }
            c => push(c.encode_utf8(&mut buf), at, &mut out),
        }
    }
    (out, map)
}

fn walk<'a>(node: &LinkedNode<'a>, each: &mut impl FnMut(&LinkedNode<'a>)) {
    let mut leaf = true;
    for child in node.children() {
        leaf = false;
        walk(&child, each);
    }
    if leaf {
        each(node);
    }
}

enum Role {
    Use,
    Definition,
    Other,
}

/// Ce mot est-il l'utilisation du nom, sa définition, ou autre chose qui s'écrit pareil ?
fn role(leaf: &LinkedNode, module: &str) -> Role {
    let first = leaf.prev_sibling().is_none();
    let Some(parent) = leaf.parent() else { return Role::Other };
    match parent.kind() {
        SyntaxKind::LetBinding if !leaf.prev_sibling().is_some_and(|p| p.kind() == SyntaxKind::Eq) => return defined(parent),
        SyntaxKind::Closure if first => {
            return parent.parent().filter(|p| p.kind() == SyntaxKind::LetBinding).map_or(Role::Other, defined);
        }
        SyntaxKind::Params | SyntaxKind::Destructuring => return Role::Other,
        SyntaxKind::Named if first => return Role::Other,
        // `info.titre` est un champ ; `mise-en-page.titre` est bien la fonction du fichier mise-en-page.typ.
        SyntaxKind::FieldAccess if !first && !parent.children().next().is_some_and(|m| m.leaf_text() == module) => return Role::Other,
        _ => {}
    }
    // `#import` ne montre rien ; `#show: carnet` s'applique à tout : y aller n'aiderait pas.
    let mut up = Some(parent);
    while let Some(n) = up {
        if matches!(n.kind(), SyntaxKind::ModuleImport | SyntaxKind::ImportItems | SyntaxKind::ShowRule) || shadows(n, leaf.leaf_text()) {
            return Role::Other;
        }
        up = n.parent();
    }
    Role::Use
}

/// Un `let` à l'intérieur d'un bloc ne redéfinit pas le nom pour tout le fichier.
fn defined(binding: &LinkedNode) -> Role {
    if enclosing_let(binding).is_some() && !inside_let(binding) { Role::Definition } else { Role::Other }
}

fn inside_let(binding: &LinkedNode) -> bool {
    let mut up = binding.parent();
    while let Some(n) = up {
        if n.kind() == SyntaxKind::LetBinding {
            return true;
        }
        up = n.parent();
    }
    false
}

/// Ce nom désigne-t-il ici autre chose : un paramètre de la fonction, la variable d'une boucle, un `let` du même bloc ?
fn shadows(around: &LinkedNode, name: &str) -> bool {
    let names = |n: &SyntaxNode| match n.kind() {
        SyntaxKind::Ident => n.leaf_text() == name,
        _ => n.children().find(|c| c.kind() == SyntaxKind::Ident).is_some_and(|c| c.leaf_text() == name),
    };
    match around.kind() {
        SyntaxKind::Closure => around.get().children().filter(|c| c.kind() == SyntaxKind::Params).flat_map(|p| p.children()).any(|p| {
            if p.kind() == SyntaxKind::Destructuring { p.children().any(names) } else { names(p) }
        }),
        SyntaxKind::ForLoop => around.get().children().take_while(|c| c.kind() != SyntaxKind::In).any(|p| {
            if p.kind() == SyntaxKind::Destructuring { p.children().any(names) } else { names(p) }
        }),
        // Le contenu d'un bloc { } ou [ ] ; pas celui du fichier, dont les `#let` sont ceux qu'on cherche.
        SyntaxKind::Code | SyntaxKind::Markup if around.parent().is_some() => around.get().children().filter(|c| c.kind() == SyntaxKind::LetBinding).any(|l| {
            l.children().any(|c| match c.kind() {
                SyntaxKind::Closure => c.children().next().is_some_and(names),
                SyntaxKind::Destructuring => c.children().any(names),
                _ => false,
            }) || l.children().find(|c| c.kind() == SyntaxKind::Ident).is_some_and(names)
        }),
        _ => false,
    }
}

/// Le `#let` le plus extérieur autour d'un endroit, s'il définit quelque chose pour tout le fichier (un `let` à l'intérieur
/// d'un bloc du document fait partie du document).
fn enclosing_let(leaf: &LinkedNode) -> Option<Option<String>> {
    let mut found: Option<&LinkedNode> = None;
    let mut local = false;
    let mut up = Some(leaf);
    while let Some(n) = up {
        match n.kind() {
            SyntaxKind::LetBinding => {
                found = Some(n);
                local = false;
            }
            SyntaxKind::CodeBlock | SyntaxKind::ContentBlock | SyntaxKind::Closure => local = true,
            _ => {}
        }
        up = n.parent();
    }
    let binding = found.filter(|_| !local)?;
    Some(binding.children().find_map(|c| match c.kind() {
        SyntaxKind::Ident => Some(c.leaf_text().to_string()),
        SyntaxKind::Closure => c.children().find(|n| n.kind() == SyntaxKind::Ident).map(|n| n.leaf_text().to_string()),
        _ => None,
    }))
}
