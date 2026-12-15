//! Documentation de Typst, hors ligne : elle est dans le moteur lui-même, donc toujours celle de la version installée.

use std::sync::LazyLock;

use typst::foundations::{CastInfo, Func, Repr, Scope, Value};
use typst::{Library, LibraryExt};

struct Entry {
    /// Nom complet : « table », « table.cell », « array.map », « calc.max ».
    path: String,
    title: String,
    docs: String,
    keywords: String,
    params: String,
}

fn types(c: &CastInfo) -> String {
    match c {
        CastInfo::Any => "n'importe quoi".into(),
        CastInfo::Value(v, _) => v.repr().to_string(),
        CastInfo::Type(t) => t.short_name().to_string(),
        CastInfo::Union(l) => l.iter().map(types).collect::<Vec<_>>().join(" | "),
    }
}

fn params(f: &Func) -> String {
    let mut s = String::new();
    for p in f.params() {
        let Some(p) = p.to_native() else { continue };
        let how = if p.named {
            format!("{}:", p.name)
        } else if p.variadic {
            format!("..{}", p.name)
        } else if p.required {
            format!("{} (obligatoire)", p.name)
        } else {
            format!("{} (sans nom)", p.name)
        };
        let default = p.default.map(|d| format!(", par défaut {}", d().repr())).unwrap_or_default();
        s.push_str(&format!("- {how} {}{default} — {}\n", types(&p.input), summary(p.docs, 300)));
    }
    s
}

/// Début d'un texte, sur une ligne, sans ses exemples.
fn summary(s: &str, max: usize) -> String {
    let one = s.split("```").next().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= max {
        one
    } else {
        one.chars().take(max).collect::<String>() + "…"
    }
}

fn collect(scope: &Scope, prefix: &str, out: &mut Vec<Entry>) {
    for (name, b) in scope.iter() {
        let path = format!("{prefix}{name}");
        if out.iter().any(|e| e.path == path) || prefix.matches('.').count() > 2 {
            continue;
        }
        let inner = format!("{path}.");
        match b.read() {
            Value::Func(f) => {
                let Some(docs) = f.docs() else { continue };
                out.push(Entry { path, title: f.title().unwrap_or_default().into(), docs: docs.into(), keywords: f.keywords().join(" "), params: params(f) });
                if let Some(s) = f.scope() {
                    collect(s, &inner, out);
                }
            }
            Value::Type(t) => {
                let p = t.constructor().map(|f| params(&f)).unwrap_or_default();
                out.push(Entry { path, title: t.title().into(), docs: t.docs().into(), keywords: t.keywords().join(" "), params: p });
                collect(t.scope(), &inner, out);
            }
            Value::Module(m) => collect(m.scope(), &inner, out),
            _ => {}
        }
    }
}

static INDEX: LazyLock<Vec<Entry>> = LazyLock::new(|| {
    let lib = Library::default();
    let mut out = vec![];
    collect(lib.global.scope(), "", &mut out);
    collect(lib.math.scope(), "math.", &mut out);
    out
});

const MAX_DOC: usize = 6000;

fn full(e: &Entry) -> String {
    let mut s = format!("# {} ({})\n{}\n", e.path, e.title, e.docs.trim());
    if s.chars().count() > MAX_DOC {
        s = s.chars().take(MAX_DOC).collect::<String>() + "…\n";
    }
    if !e.params.is_empty() {
        s.push_str(&format!("\nParamètres :\n{}", e.params));
    }
    s
}

/// Documentation d'une fonction ou d'un type (nom exact), sinon les entrées qui parlent le plus de `query` (la première en entier).
pub fn lookup(query: &str) -> Option<String> {
    let q = query.trim().trim_start_matches('#').trim_end_matches("()").to_lowercase();
    if q.is_empty() {
        return None;
    }
    if let Some(e) = INDEX.iter().find(|e| e.path == q).or_else(|| INDEX.iter().find(|e| e.path.strip_prefix("math.") == Some(&q))) {
        let mut s = full(e);
        let start = format!("{}.", e.path);
        let inner: Vec<&str> = INDEX.iter().filter(|x| x.path.starts_with(&start)).map(|x| x.path.as_str()).collect();
        if !inner.is_empty() {
            s.push_str(&format!("\nVoir aussi : {}\n", inner.join(", ")));
        }
        return Some(s);
    }
    let words: Vec<&str> = q.split(|c: char| !c.is_alphanumeric() && c != '-').filter(|w| w.len() > 1).collect();
    let score = |e: &Entry| -> usize {
        let (docs, ps, keys) = (e.docs.to_lowercase(), e.params.to_lowercase(), e.keywords.to_lowercase());
        let name = e.path.rsplit('.').next().unwrap_or("");
        words
            .iter()
            .map(|w| {
                let in_name = if name == *w { 40 } else if e.path.contains(w) { 12 } else { 0 };
                let in_keys = if keys.split(' ').any(|k| k == *w) { 15 } else { 0 };
                let in_params = if ps.contains(&format!("- {w}:")) { 10 } else { 0 };
                in_name + in_keys + in_params + docs.matches(w).count().min(5)
            })
            .sum()
    };
    let mut hits: Vec<(usize, &Entry)> = INDEX.iter().map(|e| (score(e), e)).filter(|(s, _)| *s > 0).collect();
    hits.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.path.len().cmp(&b.1.path.len())));
    let (_, first) = hits.first()?;
    let list: String = hits.iter().take(10).map(|(_, e)| format!("- {} : {}\n", e.path, summary(&e.docs, 120))).collect();
    Some(format!("Résultats pour « {query} » :\n{list}\n{}", full(first)))
}
