//! Help while typing a function call ("signature help"): when typing `#figure(`, all the possible parameters,
//! their types, their default value and the help of the one being written. Everything comes from Typst itself
//! (native functions), or from the project (`#let` functions, once the document is compiled): offline and always
//! right.
use serde::Serialize;
use std::sync::OnceLock;
use typst::foundations::{CastInfo, Func, ParamInfo, Repr, Value};
use typst::{Library, LibraryExt};
use typst_syntax::ast::AstNode;
use typst_syntax::{ast, LinkedNode, Side, Source, SyntaxKind};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SigParam {
    pub name: String,
    /// Accepted types and values ("content", "none", "column"…).
    pub types: Vec<String>,
    pub default: Option<String>,
    pub positional: bool,
    pub named: bool,
    pub required: bool,
    pub variadic: bool,
    /// First paragraph of the help, in plain text (English: it is Typst's documentation).
    pub docs: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Signature {
    pub name: String,
    pub docs: String,
    pub params: Vec<SigParam>,
    /// Parameter being written (index in `params`).
    pub active: Option<usize>,
    pub returns: Vec<String>,
}

fn std_library() -> &'static Library {
    static L: OnceLock<Library> = OnceLock::new();
    L.get_or_init(Library::default)
}

/// First paragraph of a Markdown help, with links and tags removed.
pub fn first_paragraph(md: &str) -> String {
    let para = md.trim().split("\n\n").next().unwrap_or("").replace('\n', " ");
    let mut out = String::new();
    let mut rest = para.as_str();
    // [text](address) → text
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

/// Describes a function: name, help, parameters (without `active`).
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

/// Value of a name of Typst's library (`figure`, `math.frac`, `calc.round`).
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

/// Signature of the call around `byte` in `text`. `resolve` gives the value of the called function when it is
/// better known (project functions, analysed by the engine); otherwise, Typst's library.
pub fn signature_at(text: &str, byte: usize, resolve: &dyn Fn(&LinkedNode) -> Option<Value>) -> Option<Signature> {
    let source = Source::detached(text);
    let root = LinkedNode::new(source.root());
    let byte = byte.min(text.len());
    let mut node = root.leaf_at(byte, Side::Before)?;
    // We go up to the arguments of a call (or of a `set` rule) surrounding the cursor.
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
    // After the closing parenthesis, or before the opening one: no longer in the call.
    let start = args.offset();
    let end = start + args.len();
    let closed = args.children().last().is_some_and(|c| c.kind() == SyntaxKind::RightParen);
    // Parenthesis not closed yet: Typst makes it an error, but the text does start with "(".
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
    // The piece (between commas) where the cursor is: named → that name; otherwise the n-th positional.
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
