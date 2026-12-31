//! Typst compilation, SVG preview, PDF export and code ⇄ preview navigation.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::num::NonZeroUsize;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use typst::diag::{Severity, SourceDiagnostic, Warned};
use typst::introspection::PagedPosition;
use typst::layout::{Abs, Frame, FrameItem, Point, Transform};
use typst::WorldExt;
use typst_ide::{definition, jump_from_click, jump_from_cursor, tooltip, Definition, Jump, Tooltip};
use typst_syntax::Side;
use typst_layout::PagedDocument;
use typst_pdf::PdfOptions;
use typst_svg::SvgOptions;
use typst_syntax::DiagSpanKind;

use crate::error::{Error, Result};
use crate::world::{file_label, ProjectWorld};

#[derive(Debug, Clone, Deserialize)]
pub struct CompileRequest {
    pub root: String,
    /// File to compile, relative to the root (`main.typ`).
    pub main: String,
    /// Unsaved content of the open tabs: relative path → text.
    #[serde(default)]
    pub overlay: HashMap<String, String>,
}

pub struct SvgPage {
    pub width: f64,
    pub height: f64,
    pub mark: crate::slides::PageMark,
    pub svg: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PageOut {
    pub index: usize,
    /// Dimensions in typographic points.
    pub width: f64,
    pub height: f64,
    /// Fingerprint of the page content: identical as long as the page does not change.
    /// Hexadecimal text: a 64-bit number would not survive JavaScript intact.
    pub hash: String,
    /// Speaker notes and slide steps (see `slides`).
    #[serde(flatten)]
    pub mark: crate::slides::PageMark,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Diag {
    pub severity: &'static str,
    pub file: Option<String>,
    /// Line and column numbers starting at 1.
    pub line: usize,
    pub column: usize,
    pub end_line: usize,
    pub end_column: usize,
    pub message: String,
    pub hints: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CompileOutput {
    pub ok: bool,
    /// `true` if a more recent request replaced this one before it started: to be ignored.
    pub superseded: bool,
    pub pages: Vec<PageOut>,
    pub diagnostics: Vec<Diag>,
    pub ms: u64,
    /// Number of words of the rendered text (excluding code).
    pub words: usize,
    /// Trial only (`check`): project files Typst read (bibliographies and data included). A missing file is not used by the document.
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JumpTarget {
    /// "file", "url" or "page"
    pub kind: &'static str,
    pub file: Option<String>,
    pub line: usize,
    pub column: usize,
    pub url: Option<String>,
    pub page: usize,
    pub x: f64,
    pub y: f64,
    /// Several possible places (see `click_back`): the interface asks which one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<JumpChoice>,
}

/// One of the possible places, with its line of code to recognise it.
#[derive(Debug, Clone, Serialize)]
pub struct JumpChoice {
    pub file: String,
    pub line: usize,
    pub column: usize,
    pub text: String,
}

impl JumpTarget {
    fn empty(kind: &'static str) -> Self {
        Self { kind, file: None, line: 1, column: 1, url: None, page: 0, x: 0.0, y: 0.0, choices: vec![] }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PreviewHit {
    pub page: usize,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

struct Session {
    world: ProjectWorld,
    doc: PagedDocument,
}

#[derive(Default)]
pub struct Engine {
    sessions: Mutex<HashMap<String, Arc<Session>>>,
    /// Only one compilation at a time per project (otherwise memory explodes when typing during a long compilation).
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    /// Number of the most recent request, per project.
    latest: Mutex<HashMap<String, u64>>,
    /// Two versions being compared in pictures (`visual_diff`): kept while the window is open.
    compared: Mutex<Option<Compared>>,
}

struct Compared {
    root: String,
    old: PagedDocument,
    new: PagedDocument,
}

/// Result of drawing a preview page.
#[derive(Debug, Clone, Serialize)]
pub struct RenderedPage {
    /// "svg" (SVG text) or "png" (base64 `data:` address, for pages heavy with photos)
    pub kind: &'static str,
    pub data: String,
    /// Approximate weight in bytes, so the interface can bound its memory.
    pub bytes: usize,
}

/// Rendering of a suggested change, before accepting it.
#[derive(Debug, Clone, Serialize)]
pub struct ProposalView {
    /// The document does not compile with it: no image.
    pub error: Option<Diag>,
    pub total: usize,
    /// Pages that differ from the current preview, from 1 (empty if the preview shows another document).
    pub changed: Vec<usize>,
    /// Page drawn, from 1.
    pub page: usize,
    pub width: f64,
    pub height: f64,
    pub image: Option<RenderedPage>,
}

/// PDF standard.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PdfNorm {
    Plain,
    /// PDF/A-2b: archiving.
    Archive,
    /// PDF/UA-1: accessible to screen readers (see `access`).
    Accessible,
}

/// Last compilation, ready to be kept on disk (see `preview_cache`).
pub struct Snapshot {
    pub words: usize,
    pub pages: Vec<SnapshotPage>,
    /// Small image (PNG) of the first page (complete, if it is a slide in several steps).
    pub cover: Option<Vec<u8>>,
}

pub struct SnapshotPage {
    pub width: f64,
    pub height: f64,
    /// Step not shown by the preview (`PageMark::folded`).
    pub folded: bool,
    /// Kind ("svg" or "png") and content; only for the first pages shown.
    pub image: Option<(&'static str, Vec<u8>)>,
}

/// Width of the cover shown on the home page, and of the heavy pages kept, in pixels.
const COVER_PX: f64 = 420.0;
const SNAPSHOT_PX: f64 = 1200.0;

/// Beyond this, a page's images are too heavy for SVG: an image at screen resolution is displayed.
const HEAVY_IMAGE_BYTES: usize = 600_000;
const HEAVY_SVG_BYTES: usize = 2_500_000;

impl Engine {
    pub fn new() -> Self {
        Self::default()
    }

    /// Compiles the project. Requests are handled one by one; if a more recent request arrives while
    /// waiting, the older one is dropped (`superseded`).
    pub fn compile(&self, req: &CompileRequest) -> CompileOutput {
        let t0 = Instant::now();
        let generation = {
            let mut l = self.latest.lock().unwrap_or_else(|e| e.into_inner());
            let g = l.entry(req.root.clone()).or_insert(0);
            *g += 1;
            *g
        };
        let lock = self.locks.lock().unwrap_or_else(|e| e.into_inner()).entry(req.root.clone()).or_default().clone();
        let _turn = lock.lock().unwrap_or_else(|e| e.into_inner());
        if self.latest.lock().unwrap_or_else(|e| e.into_inner()).get(&req.root).copied() != Some(generation) {
            return CompileOutput { ok: true, superseded: true, pages: vec![], diagnostics: vec![], ms: 0, words: 0, files: vec![] };
        }
        if crate::guard::asleep(&req.root, &req.overlay) {
            let d = Diag { severity: "error", file: Some(req.main.clone()), line: 1, column: 1, end_line: 1, end_column: 1, message: crate::guard::PAUSED.into(), hints: vec![] };
            return CompileOutput { ok: false, superseded: false, pages: vec![], diagnostics: vec![d], ms: 0, words: 0, files: vec![] };
        }
        // An internal Typst crash (rare) becomes a displayed error, instead of stopping compilation for good.
        let out = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.compile_now(req))) {
            Ok(out) => out,
            Err(p) => internal_failure(&p, t0),
        };
        // Without this, Typst's computation cache grows with each compilation and is never emptied.
        comemo::evict(3);
        if out.ms > 2000 || out.pages.len() > 150 {
            crate::journal::log(
                "PERF",
                &format!("compilation de {} : {} page(s) en {} ms (attente comprise : {} ms)", req.main, out.pages.len(), out.ms, t0.elapsed().as_millis()),
            );
        }
        out
    }

    /// Trial compilation (AI changes not accepted yet): same errors as a real compilation, but the
    /// preview is untouched and no pending compilation is dropped. No pages or words in return.
    pub fn check(&self, req: &CompileRequest) -> CompileOutput {
        let t0 = Instant::now();
        let world = match ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone()) {
            Ok(w) => w,
            Err(e) => {
                let d = Diag { severity: "error", file: None, line: 1, column: 1, end_line: 1, end_column: 1, message: e.to_string(), hints: vec![] };
                return CompileOutput { ok: false, superseded: false, pages: vec![], diagnostics: vec![d], ms: 0, words: 0, files: vec![] };
            }
        };
        // A trial that changes the layer itself must compile as is: its errors remain errors.
        let touches_layer = LAYER_CODE.iter().any(|f| req.overlay.contains_key(*f));
        let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
            let Built { world, output, warnings, ignored, files } = if touches_layer {
                let Warned { output, warnings } = compile_doc(Path::new(&req.root), &world);
                Built { world, output, warnings, ignored: vec![], files: vec![] }
            } else {
                build(world, req)
            };
            let mut diagnostics: Vec<Diag> = match &output {
                Ok(_) => vec![],
                Err(errors) => errors.iter().map(|d| convert(&world, d)).collect(),
            };
            diagnostics.extend(ignored);
            diagnostics.extend(warnings.iter().map(|d| convert(&world, d)));
            let mut read = world.read_files();
            read.extend(files);
            read.sort();
            read.dedup();
            CompileOutput { ok: output.is_ok(), superseded: false, pages: vec![], diagnostics, ms: t0.elapsed().as_millis() as u64, words: 0, files: read }
        }));
        out.unwrap_or_else(|p| internal_failure(&p, t0))
    }

    /// Image of a page (PNG in base64) with changes not accepted yet: the AI looks at the result. The preview is
    /// untouched. Also returns the number of pages; a compilation error is returned as is.
    pub fn page_image(&self, req: &CompileRequest, page: usize) -> Result<(String, usize)> {
        let failed = || Error::msg("Image de la page impossible à fabriquer.");
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let Built { world, output, .. } = build(world, req);
            let doc = output.map_err(|errors| {
                let d = errors.first().map(|d| convert(&world, d)).map(|d| format!("{}:{} : {}", d.file.unwrap_or_default(), d.line, d.message));
                Error::msg(format!("Le document ne compile pas : {}", d.unwrap_or_default()))
            })?;
            let total = doc.pages().len();
            let p = doc.pages().get(page.saturating_sub(1)).ok_or_else(|| Error::msg(format!("La page {page} n'existe pas : le document a {total} page(s).")))?;
            // Fine enough to read the text, small enough not to cost many tokens.
            let longest = p.frame.width().to_pt().max(p.frame.height().to_pt()).max(1.0);
            let ppp = (1200.0 / longest).clamp(0.2, 4.0);
            let png = typst_render::render(p, &typst_render::RenderOptions { pixel_per_pt: ppp.into(), render_bleed: false }).encode_png().map_err(|_| failed())?;
            use base64::Engine as _;
            Ok((base64::engine::general_purpose::STANDARD.encode(png), total))
        }))
        .unwrap_or_else(|_| Err(failed()))
    }

    /// Rendering of a suggested change (AI or colleague), not accepted yet; the preview is untouched. `req` contains the
    /// modified text; `from`..`to` (UTF-16): the new passage in `file`, to show the page where it lands. `page`: a given page.
    pub fn proposal_view(&self, req: &CompileRequest, file: &str, from: usize, to: usize, page: Option<usize>, width_px: u32) -> Result<ProposalView> {
        let t0 = Instant::now();
        let none = |d: Diag| ProposalView { error: Some(d), total: 0, changed: vec![], page: 0, width: 0.0, height: 0.0, image: None };
        if crate::guard::asleep(&req.root, &req.overlay) {
            return Err(Error::msg(crate::guard::PAUSED));
        }
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
        let old = self.session(&req.root).filter(|s| file_label(typst::World::main(&s.world)) == req.main);
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let Built { world, output, .. } = build(world, req);
            let doc = match output {
                Ok(d) => d,
                Err(errors) => return Ok(none(errors.first().map(|d| convert(&world, d)).ok_or_else(|| Error::msg("Erreur de Typst"))?)),
            };
            let pages = doc.pages();
            let before: std::collections::HashSet<u64> = old.iter().flat_map(|s| s.doc.pages()).map(|p| frame_hash(&p.frame)).collect();
            let changed: Vec<usize> = if old.is_none() { vec![] } else {
                pages.iter().enumerate().filter(|(_, p)| !before.contains(&frame_hash(&p.frame))).map(|(i, _)| i + 1).collect()
            };
            // Page of the new text; otherwise (setting, deletion) the first one that changes.
            let written = || {
                let source = typst::World::source(&world, world.project_file(file)?).ok()?;
                let (a, b) = (source.lines().utf16_to_byte(from)?, source.lines().utf16_to_byte(to)?);
                let mut at = vec![];
                text_spots(&typst_syntax::LinkedNode::new(source.root()), a, b, &mut at);
                at.into_iter().take(200).find_map(|byte| jump_from_cursor(&doc, &source, byte).into_iter().next()).map(|p| p.page.get())
            };
            let n = page.or_else(written).or_else(|| changed.first().copied()).unwrap_or(1).clamp(1, pages.len().max(1));
            let p = pages.get(n - 1).ok_or_else(|| Error::msg("Document vide."))?;
            Ok(ProposalView {
                error: None, total: pages.len(), changed, page: n, width: p.frame.width().to_pt(), height: p.frame.height().to_pt(), image: draw_page(p, width_px),
            })
        }))
        .unwrap_or_else(|p| Ok(none(internal_failure(&p, t0).diagnostics.remove(0))))
    }

    /// Two versions of the document, page by page. `old`, `new`: `git:<commit>`, `backup:<name>` (`data`: folder of the backups),
    /// or empty for the text of today (`req`). The pages are then drawn on demand (`compared_page`); the preview is untouched.
    pub fn compare_versions(&self, data: &Path, req: &CompileRequest, old: &str, new: &str) -> Result<crate::visual_diff::VisualDiff> {
        use crate::visual_diff::{checkout, compare, VisualDiff};
        if crate::guard::asleep(&req.root, &req.overlay) {
            return Err(Error::msg(crate::guard::PAUSED));
        }
        self.compare_close();
        let t0 = Instant::now();
        let compiled = |key: &str| -> Result<std::result::Result<PagedDocument, Diag>> {
            let folder = if key.is_empty() { None } else { Some(checkout(data, Path::new(&req.root), key)?) };
            let req = match &folder {
                None => req.clone(),
                Some(f) => CompileRequest { root: f.path().to_string_lossy().into_owned(), main: req.main.clone(), overlay: HashMap::new() },
            };
            if !Path::new(&req.root).join(&req.main).is_file() && !req.overlay.contains_key(&req.main) {
                return Err(Error::msg(format!("« {} » n'existait pas encore dans cette version.", req.main)));
            }
            let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
            Ok(std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let Built { world, output, .. } = build(world, &req);
                output.map_err(|e| e.first().map(|d| convert(&world, d)).unwrap_or_else(|| internal_failure(&(Box::new("Typst") as Box<dyn std::any::Any + Send>), t0).diagnostics.remove(0)))
            })).unwrap_or_else(|p| Err(internal_failure(&p, t0).diagnostics.remove(0))))
        };
        let broken = |side, error| Ok(VisualDiff { broken: Some(side), error: Some(error), ..Default::default() });
        let before = match compiled(old)? { Ok(d) => d, Err(e) => return broken("old", e) };
        let after = match compiled(new)? { Ok(d) => d, Err(e) => return broken("new", e) };
        let pages = |d: &PagedDocument| crate::slides::kept(&crate::slides::page_marks(d)).into_iter().map(|(i, _)| i).collect::<Vec<_>>();
        let out = compare(&before, &pages(&before), &after, &pages(&after));
        *self.compared.lock().unwrap_or_else(|e| e.into_inner()) = Some(Compared { root: req.root.clone(), old: before, new: after });
        comemo::evict(3);
        Ok(out)
    }

    /// Page (from 0) of one of the versions being compared. `None`: window closed in the meantime.
    pub fn compared_page(&self, root: &str, old: bool, page: usize, width_px: u32) -> Option<RenderedPage> {
        let both = self.compared.lock().unwrap_or_else(|e| e.into_inner());
        let c = both.as_ref().filter(|c| c.root == root)?;
        draw_page((if old { &c.old } else { &c.new }).pages().get(page)?, width_px)
    }

    /// Window closed: both documents leave the memory.
    pub fn compare_close(&self) {
        *self.compared.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    /// Preview of a diagram of the "Diagram" window, in SVG, on a presentation page (nothing is written).
    /// The project's files are used if they exist (they may have been edited), otherwise Typhiv's, in memory.
    pub fn schema_svg(&self, root: &str, code: &str) -> Result<(String, f64, f64)> {
        const MAIN: &str = ".typhive/schema-apercu.typ";
        let mut overlay = HashMap::new();
        let name: String = code.trim_start().trim_start_matches('#').chars().take_while(|c| c.is_ascii_alphabetic() || *c == '-').collect();
        let files = crate::slides::schema_files(&name).ok_or_else(|| Error::msg(format!("Schéma inconnu : {name}")))?;
        let import = if crate::slides::own_schemas(Path::new(root)) { crate::slides::SCHEMAS_FILE.to_string() } else { files[0].0.clone() };
        for (path, text) in files {
            if !Path::new(root).join(&path).exists() {
                overlay.insert(path, text);
            }
        }
        overlay.insert(MAIN.to_string(), format!("#import \"/{import}\": {name}\n#set page(width: 25.4cm, height: auto, margin: 0.6cm, fill: white)\n#set text(size: 18pt)\n{code}\n"));
        let world = ProjectWorld::new(Path::new(root), MAIN, overlay)?;
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let doc = compile_doc(Path::new(root), &world).output.map_err(|errors| {
                Error::msg(errors.first().map(|d| d.message.to_string()).unwrap_or_else(|| "Erreur de Typst".into()))
            })?;
            let p = doc.pages().first().ok_or_else(|| Error::msg("Schéma vide."))?;
            Ok((typst_svg::svg(p, &SvgOptions::default()), p.frame.width().to_pt(), p.frame.height().to_pt()))
        }))
        .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))))
    }

    /// A single Typst annotation, as SVG (preview during the presentation, before keeping it in the layer).
    /// Returns the image, the width and height of the box in points, and the margin around it in the image
    /// (`sticker_pad`); a Typst error is returned as is.
    pub fn sticker_svg(&self, root: &str, code: &str, width_pt: Option<f64>, size_pt: Option<f64>) -> Result<(String, f64, f64, f64)> {
        const MAIN: &str = ".typhive/annotation-essai.typ";
        let mut overlay = HashMap::new();
        overlay.insert(MAIN.to_string(), crate::slides::sticker_source(code, width_pt, size_pt));
        let world = ProjectWorld::new(Path::new(root), MAIN, overlay)?;
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let doc = compile_doc(Path::new(root), &world).output.map_err(|errors| {
                Error::msg(errors.first().map(|d| d.message.to_string()).unwrap_or_else(|| "Erreur de Typst".into()))
            })?;
            let p = doc.pages().first().ok_or_else(|| Error::msg("Annotation vide."))?;
            let pad = crate::slides::sticker_pad(size_pt);
            Ok((typst_svg::svg(p, &SvgOptions::default()), p.frame.width().to_pt() - 2.0 * pad, p.frame.height().to_pt() - 2.0 * pad, pad))
        }))
        .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))))
    }

    fn compile_now(&self, req: &CompileRequest) -> CompileOutput {
        let t0 = Instant::now();
        let fail = |msg: String| CompileOutput {
            ok: false,
            superseded: false,
            pages: vec![],
            diagnostics: vec![Diag {
                severity: "error",
                file: None,
                line: 1,
                column: 1,
                end_line: 1,
                end_column: 1,
                message: msg,
                hints: vec![],
            }],
            ms: t0.elapsed().as_millis() as u64,
            words: 0,
            files: vec![],
        };
        let world = match ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone()) {
            Ok(w) => w,
            Err(e) => return fail(e.to_string()),
        };
        let Built { world, output, warnings, mut ignored, .. } = build(world, req);
        match output {
            Ok(doc) => {
                ignored.extend(warnings.iter().map(|d| convert(&world, d)));
                let diagnostics = ignored;
                let pages = page_infos(&doc, &world);
                let words = count_words(&doc, &pages.iter().map(|p| p.mark.folded).collect::<Vec<_>>());
                self.sessions
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .insert(req.root.clone(), Arc::new(Session { world, doc }));
                CompileOutput { ok: true, superseded: false, pages, diagnostics, ms: t0.elapsed().as_millis() as u64, words, files: vec![] }
            }
            Err(errors) => {
                // The last valid session is kept: the preview stays clickable.
                let mut diagnostics: Vec<Diag> = errors.iter().map(|d| convert(&world, d)).collect();
                diagnostics.extend(ignored);
                diagnostics.extend(warnings.iter().map(|d| convert(&world, d)));
                CompileOutput { ok: false, superseded: false, pages: vec![], diagnostics, ms: t0.elapsed().as_millis() as u64, words: 0, files: vec![] }
            }
        }
    }

    /// Compiles and writes the PDF. Fails if errors remain.
    pub fn export_pdf(&self, req: &CompileRequest, dest: &Path) -> Result<u64> {
        self.export_pdf_as(req, dest, PdfNorm::Plain)
    }

    /// Like `export_pdf`, in a standard required by some schools and public bodies.
    pub fn export_pdf_as(&self, req: &CompileRequest, dest: &Path, norm: PdfNorm) -> Result<u64> {
        let _turn = self.locks.lock().unwrap_or_else(|e| e.into_inner()).entry(req.root.clone()).or_default().clone();
        let _turn = _turn.lock().unwrap_or_else(|e| e.into_inner());
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.export_pdf_now(req, dest, norm)))
            .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))));
        comemo::evict(3);
        r
    }

    fn export_pdf_now(&self, req: &CompileRequest, dest: &Path, norm: PdfNorm) -> Result<u64> {
        if norm == PdfNorm::Accessible {
            let bytes = accessible_pdf(req)?.map_err(|_| Error::msg("Il manque encore des informations pour un PDF accessible : ouvrez « PDF accessible (PDF/UA) » dans le menu Exporter."))?;
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(dest, &bytes)?;
            return Ok(bytes.len() as u64);
        }
        let archival = norm == PdfNorm::Archive;
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
        let doc = build(world, req).output.map_err(|errs| {
            let first = errs.first().map(|d| d.message.to_string()).unwrap_or_default();
            Error::msg(format!("Export impossible : {} erreur(s), par exemple « {first} »", errs.len()))
        })?;
        let bytes = typst_pdf::pdf(&doc, &complete_slides(&doc, pdf_options(norm)?)).map_err(|errs| {
            let first = errs.first().map(|d| d.message.to_string()).unwrap_or_default();
            if archival {
                Error::msg(format!("Ce document ne peut pas être exporté en PDF/A : {first}. Le PDF normal, lui, fonctionne."))
            } else {
                Error::msg(format!("Export PDF impossible : {first}"))
            }
        })?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(dest, &bytes)?;
        Ok(bytes.len() as u64)
    }

    /// Exports the document as `pdf`, `png` or `svg`. For png/svg, one page = one file:
    /// `name.png` if there is a single page, otherwise `name-1.png`, `name-2.png`… `ppi`: PNG resolution.
    /// Returns the files written.
    pub fn export(&self, req: &CompileRequest, dest: &Path, format: &str, ppi: u32) -> Result<Vec<String>> {
        if matches!(format, "pdf" | "pdfa" | "pdfua") {
            self.export_pdf_as(req, dest, match format { "pdfa" => PdfNorm::Archive, "pdfua" => PdfNorm::Accessible, _ => PdfNorm::Plain })?;
            let mut out = vec![dest.to_string_lossy().into_owned()];
            if let Some(p) = self.write_pdfpc(req, dest) {
                out.push(p);
            }
            return Ok(out);
        }
        if format == "handout" || format == "handout-notes" {
            self.export_handout(req, dest, format == "handout-notes")?;
            return Ok(vec![dest.to_string_lossy().into_owned()]);
        }
        let _turn = self.locks.lock().unwrap_or_else(|e| e.into_inner()).entry(req.root.clone()).or_default().clone();
        let _turn = _turn.lock().unwrap_or_else(|e| e.into_inner());
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.export_pages_now(req, dest, format, ppi)))
            .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))));
        comemo::evict(3);
        r
    }

    /// Presentation with notes or steps: `name.pdfpc` next to the PDF (`None`: nothing to write, or cannot be written;
    /// the PDF itself is already there).
    fn write_pdfpc(&self, req: &CompileRequest, dest: &Path) -> Option<String> {
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone()).ok()?;
        let doc = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| build(world, req).output.ok())).ok()??;
        let marks = crate::slides::page_marks(&doc);
        if !crate::slides::has_slide_marks(&marks) {
            return None;
        }
        let file = dest.with_extension("pdfpc");
        let marks: Vec<_> = crate::slides::kept(&marks).into_iter().map(|(_, m)| m).collect();
        std::fs::write(&file, crate::slides::pdfpc_json(&marks)).ok()?;
        Some(file.to_string_lossy().into_owned())
    }

    /// Handout as PDF: last step of each slide, two per sheet (three with the notes beside them).
    pub fn export_handout(&self, req: &CompileRequest, dest: &Path, with_notes: bool) -> Result<u64> {
        let _turn = self.locks.lock().unwrap_or_else(|e| e.into_inner()).entry(req.root.clone()).or_default().clone();
        let _turn = _turn.lock().unwrap_or_else(|e| e.into_inner());
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.export_handout_now(req, dest, with_notes)))
            .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))));
        comemo::evict(3);
        r
    }

    fn export_handout_now(&self, req: &CompileRequest, dest: &Path, with_notes: bool) -> Result<u64> {
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
        let doc = build(world, req).output.map_err(|errs| {
            let first = errs.first().map(|d| d.message.to_string()).unwrap_or_default();
            Error::msg(format!("Export impossible : {} erreur(s), par exemple « {first} »", errs.len()))
        })?;
        let marks = crate::slides::page_marks(&doc);
        let title = dest.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let sizes: Vec<(f64, f64)> = doc.pages().iter().map(|p| (p.frame.width().to_pt(), p.frame.height().to_pt())).collect();
        let (src, pages) = crate::slides::handout_source(&marks, &sizes, &title, with_notes);
        // The slide images and the handout document, in memory only: nothing is written in the project.
        const DIR: &str = ".typhive/polycopie";
        let mut overlay = HashMap::new();
        for (k, &i) in pages.iter().enumerate() {
            overlay.insert(format!("{DIR}/slide-{k}.svg"), typst_svg::svg(&doc.pages()[i], &SvgOptions::default()));
        }
        let main = format!("{DIR}/polycopie.typ");
        overlay.insert(main.clone(), src);
        let hw = ProjectWorld::new(Path::new(&req.root), &main, overlay)?;
        let hdoc = compile_doc(Path::new(&req.root), &hw).output.map_err(|errs| {
            Error::msg(format!("Polycopié impossible : {}", errs.first().map(|d| d.message.to_string()).unwrap_or_default()))
        })?;
        let bytes = typst_pdf::pdf(&hdoc, &pdf_options(PdfNorm::Plain)?).map_err(|errs| {
            Error::msg(format!("Polycopié impossible : {}", errs.first().map(|d| d.message.to_string()).unwrap_or_default()))
        })?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(dest, &bytes)?;
        Ok(bytes.len() as u64)
    }

    /// Each page as SVG, with its steps and videos ("Web presentation" export).
    pub fn pages_svg(&self, req: &CompileRequest) -> Result<Vec<SvgPage>> {
        let _turn = self.locks.lock().unwrap_or_else(|e| e.into_inner()).entry(req.root.clone()).or_default().clone();
        let _turn = _turn.lock().unwrap_or_else(|e| e.into_inner());
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
            let doc = build(world, req).output.map_err(|errs| {
                let first = errs.first().map(|d| d.message.to_string()).unwrap_or_default();
                Error::msg(format!("Export impossible : {} erreur(s), par exemple « {first} »", errs.len()))
            })?;
            let marks = crate::slides::page_marks(&doc);
            Ok(doc.pages().iter().zip(marks).map(|(p, mark)| SvgPage {
                width: p.frame.width().to_pt(), height: p.frame.height().to_pt(), mark, svg: typst_svg::svg(p, &SvgOptions::default()),
            }).collect())
        }))
        .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))));
        comemo::evict(3);
        r
    }

    fn export_pages_now(&self, req: &CompileRequest, dest: &Path, format: &str, ppi: u32) -> Result<Vec<String>> {
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
        let doc = build(world, req).output.map_err(|errs| {
            let first = errs.first().map(|d| d.message.to_string()).unwrap_or_default();
            Error::msg(format!("Export impossible : {} erreur(s), par exemple « {first} »", errs.len()))
        })?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let pages: Vec<_> = crate::slides::kept(&crate::slides::page_marks(&doc)).into_iter().map(|(i, _)| &doc.pages()[i]).collect();
        let n = pages.len();
        let stem = dest.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "page".into());
        let dir = dest.parent().unwrap_or(Path::new("."));
        let mut written = vec![];
        for (i, page) in pages.into_iter().enumerate() {
            let file = if n == 1 { dest.to_path_buf() } else { dir.join(format!("{stem}-{}.{format}", i + 1)) };
            match format {
                "svg" => std::fs::write(&file, typst_svg::svg(page, &SvgOptions::default()))?,
                "png" => {
                    let ppp = ppi.clamp(36, 600) as f64 / 72.0;
                    let pix = typst_render::render(page, &typst_render::RenderOptions { pixel_per_pt: ppp.into(), render_bleed: false });
                    let png = pix.encode_png().map_err(|e| Error::msg(format!("Export PNG impossible : {e}")))?;
                    std::fs::write(&file, png)?;
                }
                other => return Err(Error::msg(format!("Format d'export inconnu : {other}"))),
            }
            written.push(file.to_string_lossy().into_owned());
        }
        Ok(written)
    }

    fn session(&self, root: &str) -> Option<Arc<Session>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner()).get(root).cloned()
    }

    /// Draws a preview page. `hash` is the fingerprint seen by the interface: if the document changed in
    /// the meantime, `None` is returned and the interface will ask again after the next compilation.
    /// `width_px`: display width in pixels (used only for heavy pages, drawn as an image).
    pub fn render_page(&self, root: &str, index: usize, hash: u64, width_px: u32) -> Option<RenderedPage> {
        let s = self.session(root)?;
        let page = s.doc.pages().get(index)?;
        if frame_hash(&page.frame) != hash {
            return None;
        }
        draw_page(page, width_px)
    }

    /// The first `n` pages drawn and the cover, if the last successful compilation really is that of `main`.
    pub fn snapshot(&self, root: &str, main: &str, n: usize) -> Option<Snapshot> {
        let s = self.session(root)?;
        if file_label(typst::World::main(&s.world)) != main || s.doc.pages().is_empty() {
            return None;
        }
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let png = |page: &typst_layout::Page, px: f64, most: f64| {
                let ppp = (px / page.frame.width().to_pt().max(1.0)).min(most / page.frame.height().to_pt().max(1.0)).clamp(0.05, 4.0);
                typst_render::render(page, &typst_render::RenderOptions { pixel_per_pt: ppp.into(), render_bleed: false }).encode_png().ok()
            };
            let folded: Vec<bool> = crate::slides::page_marks(&s.doc).iter().map(|m| m.folded).collect();
            let mut shown = 0;
            let pages = s
                .doc
                .pages()
                .iter()
                .zip(&folded)
                .map(|(page, &folded)| SnapshotPage {
                    width: page.frame.width().to_pt(),
                    height: page.frame.height().to_pt(),
                    folded,
                    image: (!folded && { shown += 1; shown <= n })
                        .then(|| {
                            if image_weight(&page.frame) <= HEAVY_IMAGE_BYTES {
                                let svg = typst_svg::svg(page, &SvgOptions::default());
                                if svg.len() <= HEAVY_SVG_BYTES {
                                    return Some(("svg", svg.into_bytes()));
                                }
                            }
                            png(page, SNAPSHOT_PX, 2400.0).map(|b| ("png", b))
                        })
                        .flatten(),
                })
                .collect();
            let front = folded.iter().position(|f| !f).unwrap_or(0);
            Snapshot { words: count_words(&s.doc, &folded), pages, cover: png(&s.doc.pages()[front], COVER_PX, 900.0) }
        }))
        .ok()
    }

    /// Click in the preview (coordinates in points from the top left corner) → position in the code.
    pub fn jump_from_click(&self, root: &str, page: usize, x: f64, y: f64) -> Option<JumpTarget> {
        let s = self.session(root)?;
        let pos = PagedPosition { page: NonZeroUsize::new(page)?, point: Point::new(Abs::pt(x), Abs::pt(y)) };
        match jump_from_click(&s.world, &s.doc, &pos)? {
            Jump::File(id, offset) => {
                let source = typst::World::source(&s.world, id).ok()?;
                let (l, c) = source.lines().byte_to_line_column(offset)?;
                let mut t = JumpTarget::empty("file");
                t.file = Some(file_label(id));
                t.line = l + 1;
                t.column = c + 1;
                Some(t)
            }
            Jump::Url(url) => {
                let mut t = JumpTarget::empty("url");
                t.url = Some(url.to_string());
                Some(t)
            }
            Jump::Position(p) => {
                let mut t = JumpTarget::empty("page");
                t.page = p.page.get();
                t.x = p.point.x.to_pt();
                t.y = p.point.y.to_pt();
                Some(t)
            }
        }
    }

    /// Click in the preview: the place where the user wrote what they see, rather than the inside of the function that
    /// draws it (see `click_back`). Without a better answer, like `jump_from_click`.
    pub fn jump_to_written(&self, root: &str, page: usize, x: f64, y: f64) -> Option<JumpTarget> {
        let s = self.session(root)?;
        let click = Point::new(Abs::pt(x), Abs::pt(y));
        let pos = PagedPosition { page: NonZeroUsize::new(page)?, point: click };
        let drawn = match jump_from_click(&s.world, &s.doc, &pos) {
            Some(Jump::File(file, offset)) => Some(crate::click_back::Place { file, offset }),
            None => None,
            Some(_) => return self.jump_from_click(root, page, x, y), // a link
        };
        let places = crate::click_back::climb(&s.world, &s.doc.pages().get(page - 1)?.frame, click, drawn);
        let mut choices: Vec<JumpChoice> = vec![];
        for p in places {
            let Ok(source) = typst::World::source(&s.world, p.file) else { continue };
            let Some((l, c)) = source.lines().byte_to_line_column(p.offset) else { continue };
            let file = file_label(p.file);
            if choices.iter().any(|o| o.file == file && o.line == l + 1) {
                continue;
            }
            let text = source.text().lines().nth(l).unwrap_or("").trim().chars().take(90).collect();
            choices.push(JumpChoice { file, line: l + 1, column: c + 1, text });
        }
        // The same line repeated just below (a verse sung twice): asking which one would help nobody, the first is enough.
        choices.sort_by(|a, b| (&a.file, a.line).cmp(&(&b.file, b.line)));
        if choices.windows(2).all(|w| w[0].file == w[1].file && w[0].line + 1 == w[1].line && w[0].text == w[1].text) {
            choices.truncate(1);
        }
        let Some(first) = choices.first() else { return self.jump_from_click(root, page, x, y) };
        let mut t = JumpTarget::empty("file");
        t.file = Some(first.file.clone());
        t.line = first.line;
        t.column = first.column;
        if choices.len() > 1 {
            t.choices = choices;
        }
        Some(t)
    }

    /// Hover help: documentation of a function, value of a variable… (`(kind, text)`).
    pub fn hover(&self, root: &str, file: &str, line: usize, column: usize) -> Option<(String, String)> {
        let s = self.session(root)?;
        let id = s.world.project_file(file)?;
        let source = typst::World::source(&s.world, id).ok()?;
        let byte = source.lines().line_column_to_byte(line.saturating_sub(1), column.saturating_sub(1))?;
        match tooltip(&s.world, Some(&s.doc), &source, byte, Side::After)? {
            Tooltip::Text(t) => Some(("text".into(), t.to_string())),
            Tooltip::Code(c) => Some(("code".into(), c.to_string())),
        }
    }

    /// Go to definition (function, variable, imported file). Nothing for Typst's native functions.
    pub fn definition(&self, root: &str, file: &str, line: usize, column: usize) -> Option<JumpTarget> {
        let s = self.session(root)?;
        let id = s.world.project_file(file)?;
        let source = typst::World::source(&s.world, id).ok()?;
        let byte = source.lines().line_column_to_byte(line.saturating_sub(1), column.saturating_sub(1))?;
        let mut t = JumpTarget::empty("file");
        match definition(&s.world, Some(&s.doc), &source, byte, Side::After)? {
            Definition::Span(span) => {
                let fid = span.id()?;
                let src = typst::World::source(&s.world, fid).ok()?;
                let (l, c) = src.lines().byte_to_line_column(typst::WorldExt::range(&s.world, span)?.start)?;
                t.file = Some(file_label(fid));
                t.line = l + 1;
                t.column = c + 1;
            }
            Definition::File(fid) => t.file = Some(file_label(fid)),
            Definition::Std(_) => return None,
        }
        Some(t)
    }

    /// Cursor in the code → position in the preview (to scroll and highlight).
    pub fn jump_to_preview(&self, root: &str, file: &str, line: usize, column: usize) -> Option<JumpTarget> {
        let s = self.session(root)?;
        let id = s.world.project_file(file)?;
        let source = typst::World::source(&s.world, id).ok()?;
        let byte = source.lines().line_column_to_byte(line.saturating_sub(1), column.saturating_sub(1))?;
        let pos = jump_from_cursor(&s.doc, &source, byte).into_iter().next()?;
        let mut t = JumpTarget::empty("page");
        t.page = pos.page.get();
        t.x = pos.point.x.to_pt();
        t.y = pos.point.y.to_pt();
        Some(t)
    }

    /// What is missing for an accessible PDF (PDF/UA-1). `ok`: it was really built, in memory. Nothing is written.
    pub fn access_check(&self, req: &CompileRequest) -> Result<crate::access::AccessReport> {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| access_now(req)))
            .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))))
    }

    /// Preview of a chart ("Chart" window): `code` reads its data from `CHART_DATA`, given in memory. Nothing is written.
    pub fn chart_svg(&self, root: &str, code: &str, csv: &str) -> Result<(String, f64, f64)> {
        const MAIN: &str = ".typhive/graphique-apercu.typ";
        let mut overlay = HashMap::new();
        if !Path::new(root).join(crate::slides::CHARTS_FILE).exists() || crate::slides::outdated_charts(Path::new(root)) {
            overlay.insert(crate::slides::CHARTS_FILE.to_string(), crate::slides::CHARTS_TYP.to_string());
        }
        overlay.insert(CHART_DATA.trim_start_matches('/').to_string(), csv.to_string());
        overlay.insert(MAIN.to_string(), format!("#import \"/{}\": *\n#set page(width: 16cm, height: auto, margin: 0.4cm, fill: white)\n{code}\n", crate::slides::CHARTS_FILE));
        let world = ProjectWorld::new(Path::new(root), MAIN, overlay)?;
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let doc = compile_doc(Path::new(root), &world).output.map_err(|errors| {
                Error::msg(errors.first().map(|d| d.message.to_string()).unwrap_or_else(|| "Erreur de Typst".into()))
            })?;
            let p = doc.pages().first().ok_or_else(|| Error::msg("Graphique vide."))?;
            Ok((typst_svg::svg(p, &SvgOptions::default()), p.frame.width().to_pt(), p.frame.height().to_pt()))
        }))
        .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))))
    }

    /// What a citation style looks like: with the project's own references if they can be read, otherwise with known works.
    pub fn cite_svg(&self, root: &str, style: &str, lang: &str) -> Result<(String, f64, f64)> {
        const MAIN: &str = ".typhive/citations-apercu.typ";
        let dir = Path::new(root);
        let draw = |code: String| -> Result<(String, f64, f64)> {
            let world = ProjectWorld::new(dir, MAIN, HashMap::from([(MAIN.to_string(), code)]))?;
            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let doc = compile_doc(dir, &world).output.map_err(|errors| Error::msg(errors.first().map(|d| d.message.to_string()).unwrap_or_else(|| "Erreur de Typst".into())))?;
                let p = doc.pages().first().ok_or_else(|| Error::msg("Aperçu vide."))?;
                Ok((typst_svg::svg(p, &SvgOptions::default()), p.frame.width().to_pt(), p.frame.height().to_pt()))
            }))
            .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))))
        };
        if let Some(Ok(shown)) = crate::cite_style::sample(dir, style, lang, true).map(draw) {
            return Ok(shown);
        }
        draw(crate::cite_style::sample(dir, style, lang, false).unwrap_or_default())
    }

    /// Slides of the document last compiled, for the slide sorter.
    pub fn deck(&self, root: &str) -> Result<crate::deck::DeckView> {
        let s = self.session(root).ok_or_else(|| Error::msg("Le document ne compile pas."))?;
        crate::deck::view(&s.doc, &s.world)
    }

    /// Text search in the rendered document (the glyphs of the SVG preview are not text).
    pub fn search_preview(&self, root: &str, query: &str, case_sensitive: bool) -> Vec<PreviewHit> {
        let Some(s) = self.session(root) else { return vec![] };
        if query.is_empty() {
            return vec![];
        }
        let mut hits = Vec::new();
        for (i, page) in s.doc.pages().iter().enumerate() {
            collect_hits(&page.frame, Transform::identity(), i + 1, query, case_sensitive, &mut hits);
        }
        hits
    }
}

/// Text of a crash (for the log and the message).
fn panic_text(p: &Box<dyn std::any::Any + Send>) -> String {
    p.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.downcast_ref::<String>().cloned()).unwrap_or_else(|| "inconnue".into())
}

/// Result of a compilation that crashed inside Typst: a readable error, nothing else changes.
fn internal_failure(p: &Box<dyn std::any::Any + Send>, t0: Instant) -> CompileOutput {
    let msg = panic_text(p);
    crate::journal::log("ERROR", &format!("plantage interne de Typst pendant la compilation : {msg}"));
    CompileOutput {
        ok: false,
        superseded: false,
        pages: vec![],
        diagnostics: vec![Diag {
            severity: "error",
            file: None,
            line: 1,
            column: 1,
            end_line: 1,
            end_column: 1,
            message: format!("Typst a rencontré une erreur interne : {msg}. Modifiez le passage que vous venez d'écrire, puis recompilez."),
            hints: vec![],
        }],
        ms: t0.elapsed().as_millis() as u64,
        words: 0,
        files: vec![],
    }
}

/// PDF settings: creation date (otherwise the PDF has none), tagged PDF (accessible, default in Typst),
/// and PDF/A-2b on request. Text stays text (sharp at any zoom), fonts are embedded, images keep
/// their original resolution.
pub fn pdf_options(norm: PdfNorm) -> Result<PdfOptions> {
    let now = chrono::Utc::now();
    use chrono::{Datelike, Timelike};
    let ts = typst::foundations::Datetime::from_ymd_hms(now.year(), now.month() as u8, now.day() as u8, now.hour() as u8, now.minute() as u8, now.second() as u8)
        .map(typst_pdf::Timestamp::new_utc);
    let mut o = PdfOptions { timestamp: ts, ..PdfOptions::default() };
    let standard = match norm {
        PdfNorm::Plain => return Ok(o),
        PdfNorm::Archive => typst_pdf::PdfStandard::A_2b,
        PdfNorm::Accessible => typst_pdf::PdfStandard::Ua_1,
    };
    o.standards = typst_pdf::PdfStandards::new(&[standard]).map_err(|e| Error::msg(format!("PDF/A indisponible : {}", e.message())))?;
    Ok(o)
}

/// Dimensions and fingerprint of each page. The drawing (SVG) is only done on demand, for the pages
/// really visible: over 300 pages, this is most of the time saved.
fn frame_hash(frame: &Frame) -> u64 {
    let mut h = DefaultHasher::new();
    frame.hash(&mut h);
    h.finish()
}

/// Total weight of a page's images (original bytes, before embedding in the SVG).
fn image_weight(frame: &Frame) -> usize {
    frame
        .items()
        .map(|(_, item)| match item {
            FrameItem::Image(img, _, _) => match img.kind() {
                typst::visualize::ImageKind::Raster(r) => r.data().len(),
                typst::visualize::ImageKind::Svg(v) => v.data().len(),
                typst::visualize::ImageKind::Pdf(_) => 100_000,
            },
            FrameItem::Group(g) => image_weight(&g.frame),
            _ => 0,
        })
        .sum()
}

fn page_infos(doc: &PagedDocument, world: &ProjectWorld) -> Vec<PageOut> {
    doc.pages()
        .iter()
        .enumerate()
        .map(|(index, page)| {
            PageOut { index, width: page.frame.width().to_pt(), height: page.frame.height().to_pt(), hash: format!("{:016x}", frame_hash(&page.frame)), mark: Default::default() }
        })
        .zip(crate::slides::page_marks_in(doc, Some(world)))
        .map(|(mut p, m)| {
            p.mark = m;
            p
        })
        .collect()
}

/// Every compilation of the document goes through here: it is watched, and stopped if it eats up the memory (see `guard`).
/// A page as SVG, or as an image if it is too heavy.
fn draw_page(page: &typst_layout::Page, width_px: u32) -> Option<RenderedPage> {
    if image_weight(&page.frame) <= HEAVY_IMAGE_BYTES {
        let svg = typst_svg::svg(page, &SvgOptions::default());
        if svg.len() <= HEAVY_SVG_BYTES {
            let bytes = svg.len();
            return Some(RenderedPage { kind: "svg", data: svg, bytes });
        }
    }
    let ppp: f64 = (width_px.clamp(200, 2400) as f64 / page.frame.width().to_pt()).clamp(0.3, 4.0);
    let pixmap = typst_render::render(page, &typst_render::RenderOptions { pixel_per_pt: ppp.into(), render_bleed: false });
    let png = pixmap.encode_png().ok()?;
    let bytes = png.len();
    use base64::Engine as _;
    let data = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png));
    Some(RenderedPage { kind: "png", data, bytes })
}

/// Places of written text (words, formulas) between two bytes: what `jump_from_cursor` can find on the page.
fn text_spots(node: &typst_syntax::LinkedNode, from: usize, to: usize, out: &mut Vec<usize>) {
    let r = node.range();
    if r.end <= from || r.start >= to {
        return;
    }
    if matches!(node.kind(), typst_syntax::SyntaxKind::Text | typst_syntax::SyntaxKind::MathText) {
        out.push(r.start.max(from));
    }
    for c in node.children() {
        text_spots(&c, from, to, out);
    }
}

fn compile_doc(root: &Path, world: &ProjectWorld) -> Warned<typst::diag::SourceResult<PagedDocument>> {
    let watch = crate::guard::watch(root);
    let mut out = typst::compile::<PagedDocument>(world);
    if watch.stopped() {
        if let Err(errors) = &out.output {
            if let Some(d) = errors.iter().find(|d| d.message == typst_eval::STOPPED) {
                out.output = Err(typst::ecow::eco_vec![SourceDiagnostic::error(d.span, crate::guard::TOO_MUCH)]);
            }
        }
        // Nothing of this interrupted computation must remain: neither its memory nor its error.
        comemo::evict(0);
    }
    out
}

/// Files of the annotation layer (`annotations` folder, or project root before 0.6.1).
const LAYER_CODE: [&str; 2] = [crate::slides::ANNOTATIONS_FILE, crate::slides::OLD_ANNOTATIONS_FILE];
pub(crate) const LAYER_FILES: [&str; 4] =
    [crate::slides::ANNOTATIONS_FILE, crate::slides::OLD_ANNOTATIONS_FILE, crate::slides::ANNOTATIONS_DATA, crate::slides::OLD_ANNOTATIONS_DATA];
/// Start of the warning shown when the layer is set aside (translated by `typst-errors.ts`).
pub const LAYER_IGNORED: &str = "annotations ignored: ";

/// Compiled document. `ignored`: warning if the annotation layer, damaged, was set aside.
pub(crate) struct Built {
    pub world: ProjectWorld,
    pub output: typst::diag::SourceResult<PagedDocument>,
    pub warnings: typst::ecow::EcoVec<SourceDiagnostic>,
    pub ignored: Vec<Diag>,
    /// Files read before setting the layer aside.
    pub files: Vec<String>,
}

/// Compiles. A damaged annotation layer (missing or unreadable file, wrong code) never prevents the document from
/// compiling: it is replaced in memory by an empty layer, and its error becomes a warning.
/// Second compilation in that case only.
pub(crate) fn build(world: ProjectWorld, req: &CompileRequest) -> Built {
    let Warned { output, warnings } = compile_doc(Path::new(&req.root), &world);
    let culprit = output.as_ref().err().and_then(|errors| {
        errors.iter().map(|d| convert(&world, d)).find(|d| {
            d.file.as_deref().is_some_and(|f| LAYER_FILES.contains(&f)) || (d.message.contains("not found") && d.message.contains("annotations.typ"))
        })
    });
    let plain = |world, output, warnings| Built { world, output, warnings, ignored: vec![], files: vec![] };
    let Some(mut d) = culprit else { return plain(world, output, warnings) };
    let mut overlay = world.overlay().clone();
    for f in LAYER_CODE {
        overlay.insert(f.to_string(), "#let annotations = none\n".to_string());
    }
    let Ok(bare) = ProjectWorld::new(Path::new(&req.root), &req.main, overlay) else { return plain(world, output, warnings) };
    let again = compile_doc(Path::new(&req.root), &bare);
    // Layer rewritten by hand, which provides something other than `annotations`: we cannot replace it.
    if again.output.as_ref().is_err_and(|e| e.iter().any(|d| d.message.starts_with("unresolved import"))) {
        return plain(world, output, warnings);
    }
    d.severity = "warning";
    d.message = format!("{LAYER_IGNORED}{}", d.message);
    Built { files: world.read_files(), world: bare, output: again.output, warnings: again.warnings, ignored: vec![d] }
}

/// Data of a chart during its preview.
pub const CHART_DATA: &str = "/.typhive/graphique-apercu.csv";

/// PDF of a document already prepared in memory (mail merge). The error message is Typst's.
pub(crate) fn pdf_bytes(req: &CompileRequest) -> Result<Vec<u8>> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let first = |errors: &[SourceDiagnostic]| Error::msg(errors.first().map(|d| d.message.to_string()).unwrap_or_else(|| "Erreur de Typst".into()));
        let doc = build(ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?, req).output.map_err(|e| first(&e))?;
        typst_pdf::pdf(&doc, &complete_slides(&doc, pdf_options(PdfNorm::Plain)?)).map_err(|e| first(&e))
    }))
    .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))))
}

/// A slide in several steps is a single page of the PDF, complete, as in the preview. Typst cannot keep the structure of a
/// PDF of which pages are left out: only then is it dropped (the accessible PDF goes through `for_reading`).
fn complete_slides(doc: &PagedDocument, mut options: PdfOptions) -> PdfOptions {
    let marks = crate::slides::page_marks(doc);
    if marks.iter().any(|m| m.folded) {
        let page = |i: usize| std::num::NonZeroUsize::new(i + 1);
        options.page_ranges = Some(typst::layout::PageRanges::new(crate::slides::kept(&marks).iter().map(|(i, _)| page(*i)..=page(*i)).collect()));
        options.tagged = false;
    }
    options
}

/// PDF/UA with formulas described. Inner `Err`: what Typst still refuses, with the world in which to read it.
#[allow(clippy::type_complexity)]
fn accessible_pdf(req: &CompileRequest) -> Result<std::result::Result<Vec<u8>, (ProjectWorld, Vec<SourceDiagnostic>)>> {
    let (overlay, _) = crate::access::described(Path::new(&req.root), &req.overlay)?;
    let req = CompileRequest { overlay, ..req.clone() };
    let Built { world, output, .. } = build(ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?.for_reading(), &req);
    let options = pdf_options(PdfNorm::Accessible)?;
    Ok(match output.and_then(|doc| typst_pdf::pdf(&doc, &options)) {
        Ok(bytes) => Ok(bytes),
        Err(e) => Err((world, e.into_iter().collect())),
    })
}

fn access_now(req: &CompileRequest) -> Result<crate::access::AccessReport> {
    use crate::access::*;
    let root = Path::new(&req.root);
    let (_, formulas) = described(root, &req.overlay)?;
    let mut out = AccessReport { formulas, title: suggested_title(root, &req.main, &req.overlay), ..Default::default() };
    // First the text as it is written: its positions are the right ones.
    let Built { world, output, .. } = build(ProjectWorld::new(root, &req.main, req.overlay.clone())?.for_reading(), req);
    let doc = output.map_err(|errors| {
        let d = errors.first().map(|d| convert(&world, d)).map(|d| format!("{}:{} : {}", d.file.unwrap_or_default(), d.line, d.message));
        Error::msg(format!("Le document ne compile pas : {}", d.unwrap_or_default()))
    })?;
    if let Err(errors) = typst_pdf::pdf(&doc, &pdf_options(PdfNorm::Accessible)?) {
        for i in errors.iter().filter_map(|d| access_issue(&world, d, &req.main, true)) {
            // A repeated image (header, loop) is only asked about once.
            if !out.issues.iter().any(|x| (x.kind, &x.file, x.line, x.column) == (i.kind, &i.file, i.line, i.column)) {
                out.issues.push(i);
            }
        }
    }
    drop(doc);
    if out.issues.is_empty() {
        match accessible_pdf(req)? {
            Ok(_) => out.ok = true,
            // What we could not describe (formula from a package…): shown, never hidden.
            Err((world, errors)) => out.issues = errors.iter().filter_map(|d| access_issue(&world, d, &req.main, false)).collect(),
        }
    }
    Ok(out)
}

/// `None`: a formula of the project, described automatically. `exact`: the code read is that of the files (it can be
/// written to).
fn access_issue(world: &ProjectWorld, d: &SourceDiagnostic, main: &str, exact: bool) -> Option<crate::access::AccessIssue> {
    use crate::access::*;
    let at = convert(world, d);
    let message = at.message.trim_start_matches("PDF/UA-1 error: ").to_string();
    let kind = match message.as_str() {
        m if m.contains("document title") => "title",
        m if m.contains("alt text") => "alt",
        m if m.contains("heading") => "heading",
        _ => "other",
    };
    let mut out = AccessIssue { kind, file: at.file.clone(), line: at.line, column: at.column, message, code: String::new(), image: None, fix: None };
    if kind == "title" {
        out.file = Some(main.to_string());
        out.fix = Some(Fix { file: main.to_string(), at: 0, before: "#set document(title: \"".into(), after: "\")\n".into() });
        return Some(out);
    }
    let id = match d.span.get() {
        DiagSpanKind::Number { id, .. } | DiagSpanKind::Range { id, .. } => id,
        DiagSpanKind::Detached => return Some(out),
    };
    let (Some(range), Ok(source)) = (world.range(d.span), typst::World::source(world, id)) else { return Some(out) };
    let text = source.text();
    out.code = text[range.clone()].chars().take(120).collect::<String>().replace(['\r', '\n'], " ");
    let tree = typst_syntax::LinkedNode::new(source.root());
    let node = tree.leaf_at(range.start, typst_syntax::Side::After).and_then(|leaf| {
        let mut n = leaf;
        while n.range().end < range.end {
            n = n.parent()?.clone();
        }
        owner(&n)
    });
    if let (Some(n), Some(file), "alt") = (node, at.file.filter(|f| !f.starts_with('@')), kind) {
        if n.kind() == typst_syntax::SyntaxKind::Equation {
            return if exact { None } else { Some(out) };
        }
        out.image = image_path(text, &n).map(|p| match p.strip_prefix('/') {
            Some(r) => crate::project::normalize(r),
            None => crate::project::normalize(&format!("{}/{p}", file.rsplit_once('/').map(|x| x.0).unwrap_or(""))),
        });
        if exact {
            out.fix = alt_fix(text, &n, &file);
        }
    }
    Some(out)
}

fn convert(world: &ProjectWorld, d: &SourceDiagnostic) -> Diag {
    let severity = match d.severity {
        Severity::Error => "error",
        Severity::Warning => "warning",
    };
    let mut out = Diag {
        severity,
        file: None,
        line: 1,
        column: 1,
        end_line: 1,
        end_column: 1,
        message: d.message.to_string(),
        hints: d.hints.iter().map(|h| h.v.to_string()).collect(),
    };
    let id = match d.span.get() {
        DiagSpanKind::Number { id, .. } | DiagSpanKind::Range { id, .. } => Some(id),
        DiagSpanKind::Detached => None,
    };
    if let (Some(id), Some(range)) = (id, world.range(d.span)) {
        out.file = Some(file_label(id));
        if let Ok(source) = typst::World::source(world, id) {
            let lines = source.lines();
            if let Some((l, c)) = lines.byte_to_line_column(range.start) {
                out.line = l + 1;
                out.column = c + 1;
            }
            if let Some((l, c)) = lines.byte_to_line_column(range.end) {
                out.end_line = l + 1;
                out.end_column = c + 1;
            } else {
                out.end_line = out.line;
                out.end_column = out.column;
            }
        }
    }
    out
}

fn collect_hits(
    frame: &Frame,
    ts: Transform,
    page: usize,
    query: &str,
    case_sensitive: bool,
    hits: &mut Vec<PreviewHit>,
) {
    for (pos, item) in frame.items() {
        match item {
            FrameItem::Group(g) => {
                let inner = ts
                    .pre_concat(Transform::translate(pos.x, pos.y))
                    .pre_concat(g.transform);
                collect_hits(&g.frame, inner, page, query, case_sensitive, hits);
            }
            FrameItem::Text(t) => {
                // Same Unicode rules as the search in files (byte positions in the original text).
                let found: Vec<(usize, usize)> = if case_sensitive {
                    t.text.match_indices(query).map(|(s, m)| (s, s + m.len())).collect()
                } else {
                    crate::project::find_ci(&t.text, query)
                };
                for (start, end) in found {
                    // Total width of the glyphs before and within the match.
                    let mut x0 = 0.0;
                    let mut x1 = 0.0;
                    let mut cursor = 0.0;
                    for g in &t.glyphs {
                        let adv = g.x_advance.at(t.size).to_pt();
                        let r = g.range();
                        if r.start >= start && r.start < end {
                            if r.start == start || x1 == 0.0 {
                                if r.start == start {
                                    x0 = cursor;
                                }
                            }
                            x1 = cursor + adv;
                        } else if r.start < start {
                            x0 = cursor + adv;
                        }
                        cursor += adv;
                    }
                    if x1 <= x0 {
                        continue;
                    }
                    let size = t.size.to_pt();
                    let p0 = Point::new(pos.x + Abs::pt(x0), pos.y - Abs::pt(size * 0.8)).transform(ts);
                    let p1 = Point::new(pos.x + Abs::pt(x1), pos.y + Abs::pt(size * 0.25)).transform(ts);
                    hits.push(PreviewHit {
                        page,
                        x: p0.x.to_pt().min(p1.x.to_pt()),
                        y: p0.y.to_pt().min(p1.y.to_pt()),
                        w: (p1.x.to_pt() - p0.x.to_pt()).abs(),
                        h: (p1.y.to_pt() - p0.y.to_pt()).abs(),
                    });
                }
            }
            _ => {}
        }
    }
}

/// Counts the words of the text really displayed (Typst code is not counted). A slide in several steps counts once (`folded`).
fn count_words(doc: &PagedDocument, folded: &[bool]) -> usize {
    fn walk(f: &Frame, out: &mut String) {
        for (_, item) in f.items() {
            match item {
                FrameItem::Group(g) => walk(&g.frame, out),
                FrameItem::Text(t) => {
                    out.push_str(t.text.as_str());
                    out.push(' ');
                }
                _ => {}
            }
        }
    }
    let mut all = String::new();
    for (p, _) in doc.pages().iter().zip(folded).filter(|(_, f)| !**f) {
        walk(&p.frame, &mut all);
    }
    all.split_whitespace().filter(|w| w.chars().any(|c| c.is_alphanumeric())).count()
}

impl Engine {
    /// Parameter tooltip at position `byte` of the text (as it is in the editor, saved or not).
    /// Typst functions: always. Project functions (`#let`): when the last computation is about this same text.
    pub fn signature(&self, root: &str, file: &str, text: &str, byte: usize) -> Option<crate::signature::Signature> {
        let session = self.session(root);
        let resolve = |callee: &typst_syntax::LinkedNode| -> Option<typst::foundations::Value> {
            let s = session.as_ref()?;
            let id = s.world.project_file(file)?;
            let source = typst::World::source(&s.world, id).ok()?;
            if source.text() != text {
                return None;
            }
            let node = typst_syntax::LinkedNode::new(source.root()).leaf_at(callee.offset() + 1, Side::Before)?;
            let mut n = node;
            while n.offset() != callee.offset() || n.len() != callee.len() {
                n = n.parent()?.clone();
            }
            typst_ide::analyze_expr(&s.world, &n).into_iter().next().map(|(v, _)| v)
        };
        crate::signature::signature_at(text, byte, &resolve)
    }
}
