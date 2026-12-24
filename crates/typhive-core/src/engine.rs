//! Compilation Typst, aperçu SVG, export PDF et navigation code ⇄ aperçu.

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
    /// Fichier à compiler, relatif à la racine (`main.typ`).
    pub main: String,
    /// Contenu non sauvegardé des onglets ouverts : chemin relatif → texte.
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
    /// Dimensions en points typographiques.
    pub width: f64,
    pub height: f64,
    /// Empreinte du contenu de la page : identique tant que la page ne change pas.
    /// Texte hexadécimal : un nombre de 64 bits ne passerait pas intact par le JavaScript.
    pub hash: String,
    /// Notes du présentateur et étapes de diapositive (voir `slides`).
    #[serde(flatten)]
    pub mark: crate::slides::PageMark,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Diag {
    pub severity: &'static str,
    pub file: Option<String>,
    /// Numéros de ligne et de colonne à partir de 1.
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
    /// `true` si une demande plus récente a remplacé celle-ci avant son démarrage : à ignorer.
    pub superseded: bool,
    pub pages: Vec<PageOut>,
    pub diagnostics: Vec<Diag>,
    pub ms: u64,
    /// Nombre de mots du texte rendu (hors code).
    pub words: usize,
    /// Essai seulement (`check`) : fichiers du projet que Typst a lus (bibliographies et données comprises). Un fichier absent n'est pas utilisé par le document.
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JumpTarget {
    /// "file", "url" ou "page"
    pub kind: &'static str,
    pub file: Option<String>,
    pub line: usize,
    pub column: usize,
    pub url: Option<String>,
    pub page: usize,
    pub x: f64,
    pub y: f64,
    /// Plusieurs endroits possibles (voir `click_back`) : l'interface demande lequel.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<JumpChoice>,
}

/// Un des endroits possibles, avec sa ligne de code pour le reconnaître.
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
    /// Une seule compilation à la fois par projet (sinon la mémoire explose quand on tape pendant une compilation longue).
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    /// Numéro de la demande la plus récente, par projet.
    latest: Mutex<HashMap<String, u64>>,
}

/// Résultat du dessin d'une page de l'aperçu.
#[derive(Debug, Clone, Serialize)]
pub struct RenderedPage {
    /// "svg" (texte SVG) ou "png" (adresse `data:` base64, pour les pages lourdes en photos)
    pub kind: &'static str,
    pub data: String,
    /// Poids approximatif en octets, pour que l'interface borne sa mémoire.
    pub bytes: usize,
}

/// Dernière compilation, prête à être gardée sur le disque (voir `preview_cache`).
pub struct Snapshot {
    pub words: usize,
    pub pages: Vec<SnapshotPage>,
    /// Petite image (PNG) de la première page.
    pub cover: Option<Vec<u8>>,
}

pub struct SnapshotPage {
    pub width: f64,
    pub height: f64,
    /// Genre ("svg" ou "png") et contenu ; seulement pour les premières pages.
    pub image: Option<(&'static str, Vec<u8>)>,
}

/// Largeur de la couverture montrée sur l'accueil, et des pages lourdes gardées, en pixels.
const COVER_PX: f64 = 420.0;
const SNAPSHOT_PX: f64 = 1200.0;

/// Au-delà, les images d'une page sont trop lourdes pour le SVG : on affiche une image à la résolution de l'écran.
const HEAVY_IMAGE_BYTES: usize = 600_000;
const HEAVY_SVG_BYTES: usize = 2_500_000;

impl Engine {
    pub fn new() -> Self {
        Self::default()
    }

    /// Compile le projet. Les demandes sont traitées une par une ; si une demande plus récente arrive pendant
    /// l'attente, la plus ancienne est abandonnée (`superseded`).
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
        // Un plantage interne de Typst (rare) devient une erreur affichée, au lieu d'arrêter la compilation pour de bon.
        let out = match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.compile_now(req))) {
            Ok(out) => out,
            Err(p) => internal_failure(&p, t0),
        };
        // Sans cela, le cache de calculs de Typst grossit à chaque compilation et ne se vide jamais.
        comemo::evict(3);
        if out.ms > 2000 || out.pages.len() > 150 {
            crate::journal::log(
                "PERF",
                &format!("compilation de {} : {} page(s) en {} ms (attente comprise : {} ms)", req.main, out.pages.len(), out.ms, t0.elapsed().as_millis()),
            );
        }
        out
    }

    /// Compilation d'essai (modifications de l'IA pas encore acceptées) : mêmes erreurs qu'une vraie compilation, mais
    /// l'aperçu n'est pas touché et aucune compilation en attente n'est abandonnée. Pas de pages ni de mots en retour.
    pub fn check(&self, req: &CompileRequest) -> CompileOutput {
        let t0 = Instant::now();
        let world = match ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone()) {
            Ok(w) => w,
            Err(e) => {
                let d = Diag { severity: "error", file: None, line: 1, column: 1, end_line: 1, end_column: 1, message: e.to_string(), hints: vec![] };
                return CompileOutput { ok: false, superseded: false, pages: vec![], diagnostics: vec![d], ms: 0, words: 0, files: vec![] };
            }
        };
        // Un essai qui change le calque lui-même doit compiler tel quel : ses erreurs restent des erreurs.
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

    /// Image d'une page (PNG en base64) avec des modifications pas encore acceptées : l'IA regarde le résultat. L'aperçu n'est
    /// pas touché. Renvoie aussi le nombre de pages ; une erreur de compilation est renvoyée telle quelle.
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
            // Assez fin pour lire le texte, assez petit pour ne pas coûter cher en jetons.
            let longest = p.frame.width().to_pt().max(p.frame.height().to_pt()).max(1.0);
            let ppp = (1200.0 / longest).clamp(0.2, 4.0);
            let png = typst_render::render(p, &typst_render::RenderOptions { pixel_per_pt: ppp.into(), render_bleed: false }).encode_png().map_err(|_| failed())?;
            use base64::Engine as _;
            Ok((base64::engine::general_purpose::STANDARD.encode(png), total))
        }))
        .unwrap_or_else(|_| Err(failed()))
    }

    /// Aperçu d'un schéma de la fenêtre « Schéma », en SVG, sur une page de présentation (rien n'est écrit).
    /// Le `schemas.typ` du projet sert s'il existe (on a pu le modifier), sinon celui de Typhiv, en mémoire.
    pub fn schema_svg(&self, root: &str, code: &str) -> Result<(String, f64, f64)> {
        const MAIN: &str = ".typhive/schema-apercu.typ";
        let mut overlay = HashMap::new();
        if !Path::new(root).join(crate::slides::SCHEMAS_FILE).exists() {
            overlay.insert(crate::slides::SCHEMAS_FILE.to_string(), crate::slides::SCHEMAS_TYP.to_string());
        }
        overlay.insert(MAIN.to_string(), format!("#import \"/{}\": *\n#set page(width: 25.4cm, height: auto, margin: 0.6cm, fill: white)\n#set text(size: 18pt)\n{code}\n", crate::slides::SCHEMAS_FILE));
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

    /// Une annotation Typst seule, en SVG (aperçu pendant la présentation, avant de la garder dans le calque).
    /// Renvoie l'image, la largeur et la hauteur de l'encadré en points, et la marge autour de lui dans l'image
    /// (`sticker_pad`) ; une erreur de Typst est renvoyée telle quelle.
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
                let words = count_words(&doc);
                self.sessions
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .insert(req.root.clone(), Arc::new(Session { world, doc }));
                CompileOutput { ok: true, superseded: false, pages, diagnostics, ms: t0.elapsed().as_millis() as u64, words, files: vec![] }
            }
            Err(errors) => {
                // On garde la dernière session valide : l'aperçu reste cliquable.
                let mut diagnostics: Vec<Diag> = errors.iter().map(|d| convert(&world, d)).collect();
                diagnostics.extend(ignored);
                diagnostics.extend(warnings.iter().map(|d| convert(&world, d)));
                CompileOutput { ok: false, superseded: false, pages: vec![], diagnostics, ms: t0.elapsed().as_millis() as u64, words: 0, files: vec![] }
            }
        }
    }

    /// Compile et écrit le PDF. Échoue s'il reste des erreurs.
    pub fn export_pdf(&self, req: &CompileRequest, dest: &Path) -> Result<u64> {
        self.export_pdf_as(req, dest, false)
    }

    /// Comme `export_pdf` ; `archival` : PDF/A-2b (norme d'archivage demandée par certaines écoles et administrations).
    pub fn export_pdf_as(&self, req: &CompileRequest, dest: &Path, archival: bool) -> Result<u64> {
        let _turn = self.locks.lock().unwrap_or_else(|e| e.into_inner()).entry(req.root.clone()).or_default().clone();
        let _turn = _turn.lock().unwrap_or_else(|e| e.into_inner());
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.export_pdf_now(req, dest, archival)))
            .unwrap_or_else(|p| Err(Error::msg(format!("Typst a rencontré une erreur interne : {}", panic_text(&p)))));
        comemo::evict(3);
        r
    }

    fn export_pdf_now(&self, req: &CompileRequest, dest: &Path, archival: bool) -> Result<u64> {
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone())?;
        let doc = build(world, req).output.map_err(|errs| {
            let first = errs.first().map(|d| d.message.to_string()).unwrap_or_default();
            Error::msg(format!("Export impossible : {} erreur(s), par exemple « {first} »", errs.len()))
        })?;
        let bytes = typst_pdf::pdf(&doc, &pdf_options(archival)?).map_err(|errs| {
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

    /// Exporte le document en `pdf`, `png` ou `svg`. Pour png/svg, une page = un fichier :
    /// `nom.png` si une seule page, sinon `nom-1.png`, `nom-2.png`… `ppi` : résolution du PNG.
    /// Renvoie les fichiers écrits.
    pub fn export(&self, req: &CompileRequest, dest: &Path, format: &str, ppi: u32) -> Result<Vec<String>> {
        if format == "pdf" || format == "pdfa" {
            self.export_pdf_as(req, dest, format == "pdfa")?;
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

    /// Présentation avec notes ou étapes : `nom.pdfpc` à côté du PDF (`None` : rien à écrire, ou écriture impossible ;
    /// le PDF, lui, est déjà là).
    fn write_pdfpc(&self, req: &CompileRequest, dest: &Path) -> Option<String> {
        let world = ProjectWorld::new(Path::new(&req.root), &req.main, req.overlay.clone()).ok()?;
        let doc = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| build(world, req).output.ok())).ok()??;
        let marks = crate::slides::page_marks(&doc);
        if !crate::slides::has_slide_marks(&marks) {
            return None;
        }
        let file = dest.with_extension("pdfpc");
        std::fs::write(&file, crate::slides::pdfpc_json(&marks)).ok()?;
        Some(file.to_string_lossy().into_owned())
    }

    /// Polycopié en PDF : dernière étape de chaque diapositive, deux par feuille (trois avec les notes à côté).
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
        // Les images des diapositives et le document du polycopié, en mémoire seulement : rien n'est écrit dans le projet.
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
        let bytes = typst_pdf::pdf(&hdoc, &pdf_options(false)?).map_err(|errs| {
            Error::msg(format!("Polycopié impossible : {}", errs.first().map(|d| d.message.to_string()).unwrap_or_default()))
        })?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(dest, &bytes)?;
        Ok(bytes.len() as u64)
    }

    /// Chaque page en SVG, avec ses étapes et ses vidéos (export « Présentation web »).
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
        let n = doc.pages().len();
        let stem = dest.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "page".into());
        let dir = dest.parent().unwrap_or(Path::new("."));
        let mut written = vec![];
        for (i, page) in doc.pages().iter().enumerate() {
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

    /// Dessine une page de l'aperçu. `hash` est l'empreinte vue par l'interface : si le document a changé
    /// entre-temps, on renvoie `None` et l'interface redemandera après la compilation suivante.
    /// `width_px` : largeur d'affichage en pixels (utilisée seulement pour les pages lourdes, dessinées en image).
    pub fn render_page(&self, root: &str, index: usize, hash: u64, width_px: u32) -> Option<RenderedPage> {
        let s = self.session(root)?;
        let page = s.doc.pages().get(index)?;
        if frame_hash(&page.frame) != hash {
            return None;
        }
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

    /// Les `n` premières pages dessinées et la couverture, si la dernière compilation réussie est bien celle de `main`.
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
            let pages = s
                .doc
                .pages()
                .iter()
                .enumerate()
                .map(|(i, page)| SnapshotPage {
                    width: page.frame.width().to_pt(),
                    height: page.frame.height().to_pt(),
                    image: (i < n)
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
            Snapshot { words: count_words(&s.doc), pages, cover: png(&s.doc.pages()[0], COVER_PX, 900.0) }
        }))
        .ok()
    }

    /// Clic dans l'aperçu (coordonnées en points depuis le coin haut-gauche) → position dans le code.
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

    /// Clic dans l'aperçu : l'endroit où l'utilisateur a écrit ce qu'il voit, plutôt que l'intérieur de la fonction qui le
    /// dessine (voir `click_back`). Sans meilleure réponse, comme `jump_from_click`.
    pub fn jump_to_written(&self, root: &str, page: usize, x: f64, y: f64) -> Option<JumpTarget> {
        let s = self.session(root)?;
        let click = Point::new(Abs::pt(x), Abs::pt(y));
        let pos = PagedPosition { page: NonZeroUsize::new(page)?, point: click };
        let drawn = match jump_from_click(&s.world, &s.doc, &pos) {
            Some(Jump::File(file, offset)) => Some(crate::click_back::Place { file, offset }),
            None => None,
            Some(_) => return self.jump_from_click(root, page, x, y), // un lien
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
        // La même ligne répétée juste en dessous (un vers bissé) : demander laquelle n'aiderait personne, la première suffit.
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

    /// Aide au survol : documentation d'une fonction, valeur d'une variable… (`(type, texte)`).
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

    /// Aller à la définition (fonction, variable, fichier importé). Rien pour les fonctions natives de Typst.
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

    /// Curseur dans le code → position dans l'aperçu (pour faire défiler et surligner).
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

    /// Recherche de texte dans le document rendu (les glyphes de l'aperçu SVG ne sont pas du texte).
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

/// Texte d'un plantage (pour le journal et le message).
fn panic_text(p: &Box<dyn std::any::Any + Send>) -> String {
    p.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.downcast_ref::<String>().cloned()).unwrap_or_else(|| "inconnue".into())
}

/// Résultat d'une compilation qui a planté à l'intérieur de Typst : une erreur lisible, rien d'autre ne change.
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

/// Réglages du PDF : date de création (sinon le PDF n'en a pas), PDF balisé (accessible, par défaut dans Typst),
/// et PDF/A-2b sur demande. Le texte reste du texte (net à tout zoom), les polices sont intégrées, les images gardent
/// leur résolution d'origine.
pub fn pdf_options(archival: bool) -> Result<PdfOptions> {
    let now = chrono::Utc::now();
    use chrono::{Datelike, Timelike};
    let ts = typst::foundations::Datetime::from_ymd_hms(now.year(), now.month() as u8, now.day() as u8, now.hour() as u8, now.minute() as u8, now.second() as u8)
        .map(typst_pdf::Timestamp::new_utc);
    let mut o = PdfOptions { timestamp: ts, ..PdfOptions::default() };
    if archival {
        o.standards = typst_pdf::PdfStandards::new(&[typst_pdf::PdfStandard::A_2b])
            .map_err(|e| Error::msg(format!("PDF/A indisponible : {}", e.message())))?;
    }
    Ok(o)
}

/// Dimensions et empreinte de chaque page. Le dessin (SVG) n'est fait qu'à la demande, pour les pages
/// réellement visibles : sur 300 pages, c'est l'essentiel du gain de temps.
fn frame_hash(frame: &Frame) -> u64 {
    let mut h = DefaultHasher::new();
    frame.hash(&mut h);
    h.finish()
}

/// Poids cumulé des images d'une page (octets d'origine, avant intégration au SVG).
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

/// Toute compilation du document passe par ici : elle est surveillée, et arrêtée si elle dévore la mémoire (voir `guard`).
fn compile_doc(root: &Path, world: &ProjectWorld) -> Warned<typst::diag::SourceResult<PagedDocument>> {
    let watch = crate::guard::watch(root);
    let mut out = typst::compile::<PagedDocument>(world);
    if watch.stopped() {
        if let Err(errors) = &out.output {
            if let Some(d) = errors.iter().find(|d| d.message == typst_eval::STOPPED) {
                out.output = Err(typst::ecow::eco_vec![SourceDiagnostic::error(d.span, crate::guard::TOO_MUCH)]);
            }
        }
        // Rien de ce calcul interrompu ne doit rester : ni sa mémoire, ni son erreur.
        comemo::evict(0);
    }
    out
}

/// Fichiers du calque d'annotations (dossier `annotations`, ou racine du projet avant la 0.6.1).
const LAYER_CODE: [&str; 2] = [crate::slides::ANNOTATIONS_FILE, crate::slides::OLD_ANNOTATIONS_FILE];
const LAYER_FILES: [&str; 4] =
    [crate::slides::ANNOTATIONS_FILE, crate::slides::OLD_ANNOTATIONS_FILE, crate::slides::ANNOTATIONS_DATA, crate::slides::OLD_ANNOTATIONS_DATA];
/// Début de l'avertissement montré quand le calque est laissé de côté (traduit par `typst-errors.ts`).
pub const LAYER_IGNORED: &str = "annotations ignored: ";

/// Document compilé. `ignored` : avertissement si le calque d'annotations, abîmé, a été laissé de côté.
pub(crate) struct Built {
    pub world: ProjectWorld,
    pub output: typst::diag::SourceResult<PagedDocument>,
    pub warnings: typst::ecow::EcoVec<SourceDiagnostic>,
    pub ignored: Vec<Diag>,
    /// Fichiers lus avant de laisser le calque de côté.
    pub files: Vec<String>,
}

/// Compile. Un calque d'annotations abîmé (fichier manquant, illisible, code faux) n'empêche jamais le document de
/// se compiler : il est remplacé en mémoire par un calque vide, et son erreur devient un avertissement.
/// Deuxième compilation dans ce cas seulement.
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
    // Calque réécrit à la main, qui fournit autre chose que `annotations` : on ne sait pas le remplacer.
    if again.output.as_ref().is_err_and(|e| e.iter().any(|d| d.message.starts_with("unresolved import"))) {
        return plain(world, output, warnings);
    }
    d.severity = "warning";
    d.message = format!("{LAYER_IGNORED}{}", d.message);
    Built { files: world.read_files(), world: bare, output: again.output, warnings: again.warnings, ignored: vec![d] }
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
                // Mêmes règles Unicode que la recherche dans les fichiers (positions en octets du texte d'origine).
                let found: Vec<(usize, usize)> = if case_sensitive {
                    t.text.match_indices(query).map(|(s, m)| (s, s + m.len())).collect()
                } else {
                    crate::project::find_ci(&t.text, query)
                };
                for (start, end) in found {
                    // Largeur cumulée des glyphes avant et dans la correspondance.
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

/// Compte les mots du texte réellement affiché (le code Typst n'est pas compté).
fn count_words(doc: &PagedDocument) -> usize {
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
    for p in doc.pages() {
        walk(&p.frame, &mut all);
    }
    all.split_whitespace().filter(|w| w.chars().any(|c| c.is_alphanumeric())).count()
}

impl Engine {
    /// Bulle des paramètres à la position `byte` du texte (tel qu'il est dans l'éditeur, enregistré ou non).
    /// Fonctions de Typst : toujours. Fonctions du projet (`#let`) : quand le dernier calcul porte sur ce même texte.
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
