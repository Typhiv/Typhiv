//! Aide à la saisie d'un appel de fonction (« signature help ») : en tapant `#figure(`, tous les paramètres possibles,
//! leurs types, leur valeur par défaut et l'aide de celui qu'on est en train d'écrire. Tout vient de Typst lui-même
//! (fonctions natives), ou du projet (fonctions `#let`, une fois le document compilé) : hors ligne et toujours juste.
use serde::Serialize;
use std::sync::OnceLock;
use typst::foundations::{CastInfo, Func, ParamInfo, Repr, Value};
use typst::{Library, LibraryExt};
use typst_syntax::ast::AstNode;
use typst_syntax::{ast, LinkedNode, Side, Source, SyntaxKind};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SigParam {
    pub name: String,
    /// Types et valeurs acceptés (« content », « none », « "column" »…).
    pub types: Vec<String>,
    pub default: Option<String>,
    pub positional: bool,
    pub named: bool,
    pub required: bool,
    pub variadic: bool,
    /// Premier paragraphe de l'aide, en texte simple (anglais : c'est la documentation de Typst).
    pub docs: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Signature {
    pub name: String,
    pub docs: String,
    pub params: Vec<SigParam>,
    /// Paramètre en cours d'écriture (indice dans `params`).
    pub active: Option<usize>,
    pub returns: Vec<String>,
}

fn std_library() -> &'static Library {
    static L: OnceLock<Library> = OnceLock::new();
    L.get_or_init(Library::default)
}

/// Premier paragraphe d'une aide Markdown, liens et balises retirés.
pub fn first_paragraph(md: &str) -> String {
    let para = md.trim().split("\n\n").next().unwrap_or("").replace('\n', " ");
    let mut out = String::new();
    let mut rest = para.as_str();
    // [texte](adresse) → texte
    while let Some(a) = rest.find('[') {
        out.push_str(&rest[..a]);
        let after = &rest[a + 1..];
        match after.find("](").and_then(|b| after[b + 2..].find(')').map(|c| (b, b + 2 + c))) {
            Some((b, end)) if !after[..b].contains('[') => {
                out.push_str(&after[..b]);
                rest = &after[end + 1..];
            }
            _ => {
                out.push('[');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out.trim().to_string()
}

fn types_of(info: &CastInfo) -> Vec<String> {
    let mut v: Vec<String> = vec![];
    info.walk(|c| {
        let s = match c {
            CastInfo::Any => "any".to_string(),
            CastInfo::Type(t) => t.short_name().to_string(),
            CastInfo::Value(val, _) => val.repr().to_string(),
            CastInfo::Union(_) => return,
        };
        if !v.contains(&s) {
            v.push(s);
        }
    });
    v.truncate(14);
    v
}

fn short(s: String, max: usize) -> String {
    if s.chars().count() <= max { s } else { s.chars().take(max).collect::<String>() + "…" }
}

/// Décrit une fonction : nom, aide, paramètres (sans `active`).
pub fn describe(func: &Func) -> Signature {
    let params = func
        .params()
        .filter_map(|p| {
            let name = p.name()?.to_string();
            let (types, docs) = match &p {
                ParamInfo::Native(n) => (types_of(&n.input), first_paragraph(n.docs)),
                _ => (vec![], String::new()),
            };
            Some(SigParam {
                name,
                types,
                default: p.default().map(|d| short(d.repr().to_string(), 40)),
                positional: p.positional(),
                named: p.named(),
                required: p.required(),
                variadic: p.variadic(),
                docs,
            })
        })
        .collect();
    Signature {
        name: func.name().unwrap_or("").to_string(),
        docs: func.docs().map(first_paragraph).unwrap_or_default(),
        params,
        active: None,
        returns: func.returns().map(types_of).unwrap_or_default(),
    }
}

/// Valeur d'un nom de la bibliothèque de Typst (`figure`, `math.frac`, `calc.round`).
fn std_value(callee: &LinkedNode) -> Option<Value> {
    let scope = std_library().global.scope();
    match callee.cast::<ast::Expr>()? {
        ast::Expr::Ident(id) => Some(scope.get(&id)?.read().clone()),
        ast::Expr::MathIdent(id) => Some(std_library().math.scope().get(&id)?.read().clone()),
        ast::Expr::FieldAccess(a) => match a.target() {
            ast::Expr::Ident(t) => Some(scope.get(&t)?.read().scope()?.get(&a.field())?.read().clone()),
            _ => None,
        },
        _ => None,
    }
}

/// Signature de l'appel autour de `byte` dans `text`. `resolve` donne la valeur de la fonction appelée quand on la
/// connaît mieux (fonctions du projet, analysées par le moteur) ; sinon, la bibliothèque de Typst.
pub fn signature_at(text: &str, byte: usize, resolve: &dyn Fn(&LinkedNode) -> Option<Value>) -> Option<Signature> {
    let source = Source::detached(text);
    let root = LinkedNode::new(source.root());
    let byte = byte.min(text.len());
    let mut node = root.leaf_at(byte, Side::Before)?;
    // On remonte jusqu'aux arguments d'un appel (ou d'une règle `set`) qui entourent le curseur.
    let (args, call) = loop {
        if matches!(node.kind(), SyntaxKind::Args | SyntaxKind::MathArgs) {
            if let Some(p) = node.parent() {
                if matches!(p.kind(), SyntaxKind::FuncCall | SyntaxKind::SetRule | SyntaxKind::MathCall) {
                    break (node.clone(), p.clone());
                }
            }
        }
        node = node.parent()?.clone();
    };
    // Après la parenthèse fermante, ou avant l'ouvrante : plus dans l'appel.
    let start = args.offset();
    let end = start + args.len();
    let closed = args.children().last().is_some_and(|c| c.kind() == SyntaxKind::RightParen);
    // Parenthèse pas encore fermée : Typst en fait une erreur, mais le texte commence bien par « ( ».
    let opened = text[start..].starts_with('(');
    if !opened || byte <= start || (closed && byte >= end) {
        return None;
    }
    let callee_span = match call.cast::<ast::Expr>()? {
        ast::Expr::FuncCall(c) => c.callee().span(),
        ast::Expr::MathCall(c) => c.callee().span(),
        ast::Expr::SetRule(s) => s.target().span(),
        _ => return None,
    };
    let callee = call.find(callee_span)?;
    let value = resolve(&callee).or_else(|| std_value(&callee))?;
    let func = match value {
        Value::Func(f) => f,
        Value::Type(t) => t.constructor().ok()?,
        _ => return None,
    };
    let mut sig = describe(&func);
    // Le morceau (entre virgules) où se trouve le curseur : nommé → ce nom ; sinon le n-ième positionnel.
    let mut positional = 0usize;
    let mut seg_named: Option<String> = None;
    let mut seg_pos = false;
    for c in args.children() {
        if c.offset() >= byte {
            break;
        }
        match c.kind() {
            SyntaxKind::LeftParen => {}
            SyntaxKind::RightParen => break,
            SyntaxKind::Comma => {
                if seg_pos {
                    positional += 1;
                }
                seg_named = None;
                seg_pos = false;
            }
            _ => {
                if let Some(n) = c.cast::<ast::Named>() {
                    seg_named = Some(n.name().get().to_string());
                } else if c.cast::<ast::Expr>().is_some() || c.kind() == SyntaxKind::Spread {
                    seg_pos = true;
                }
            }
        }
    }
    let active: Option<Result<String, usize>> = Some(match seg_named { Some(n) => Ok(n), None => Err(positional) });
    sig.active = match active {
        Some(Ok(name)) => sig.params.iter().position(|p| p.name == name),
        Some(Err(n)) => {
            let pos: Vec<usize> = sig.params.iter().enumerate().filter(|(_, p)| p.positional).map(|(i, _)| i).collect();
            pos.get(n).copied().or_else(|| pos.last().copied().filter(|&i| sig.params[i].variadic))
        }
        None => None,
    };
    Some(sig)
}
