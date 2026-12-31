//! The Typst "world": where the compiler fetches files, fonts and packages.
//! Files open in the editor but not saved yet (`overlay`) are served
//! first, which allows compiling while typing without writing to disk.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::foundations::IntoValue;
use typst::{Library, LibraryExt, World};
use typst_ide::IdeWorld;
use typst_kit::datetime::Time;
use typst_kit::downloader::SystemDownloader;
use typst_kit::files::{FileLoader, FileStore, FsRoot};
use typst_kit::fonts::{self, FontStore};
use typst_kit::packages::SystemPackages;
use typst_syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};

use crate::error::{Error, Result};

/// Heavy resources shared by all compilations.
struct Shared {
    library: LazyHash<Library>,
    fonts: FontStore,
    packages: SystemPackages,
}

fn shared() -> &'static Shared {
    static SHARED: OnceLock<Shared> = OnceLock::new();
    SHARED.get_or_init(|| {
        let mut fonts = FontStore::new();
        fonts.extend(fonts::embedded());
        fonts.extend(fonts::system());
        Shared {
            library: LazyHash::new(Library::default()),
            fonts,
            packages: SystemPackages::new(SystemDownloader::new(concat!(
                "typhive/",
                env!("CARGO_PKG_VERSION")
            ))),
        }
    })
}

/// To be called at startup (in a thread): loads the fonts so that the first
/// compilation is instantaneous.
pub fn warm_up() {
    let _ = shared();
}

/// Number of available fonts (useful for diagnosis).
pub fn font_count() -> usize {
    shared().fonts.book().families().count()
}

// ───────────── file memory between two compilations ─────────────
// A compilation always starts from a new "world" (the old one is still used by the displayed preview), but reading all the
// images and packages from disk again at each letter typed cost much more than Typst itself (measured in December 2026:
// 200 ms for 4 pages). So what has not changed is kept here. Idea taken from DBV Typst Editor: also reuse the
// text already parsed, of which Typst only parses the modified piece again.

/// File read, with its size and date at the time of reading.
struct Kept {
    len: u64,
    modified: std::time::SystemTime,
    bytes: Bytes,
}

/// Beyond this, start from scratch: memory stays bounded even after a long day on many projects.
const KEEP_MAX_BYTES: usize = 256 * 1024 * 1024;
const KEEP_MAX_SOURCES: usize = 4000;

#[derive(Default)]
struct FileMemory {
    /// Project files and personal packages: reused only if size and date have not moved.
    disk: HashMap<PathBuf, Kept>,
    /// Official packages (`@preview`): a published version never changes.
    published: HashMap<FileId, Bytes>,
    total: usize,
}

impl FileMemory {
    fn make_room(&mut self, adding: usize) {
        if self.total + adding > KEEP_MAX_BYTES {
            *self = Self::default();
        }
        self.total += adding;
    }
}

fn file_memory() -> std::sync::MutexGuard<'static, FileMemory> {
    static M: OnceLock<std::sync::Mutex<FileMemory>> = OnceLock::new();
    M.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

/// Texts already parsed, by project (empty folder for a package).
type SourceMemory = HashMap<(PathBuf, FileId), Source>;
fn source_memory() -> std::sync::MutexGuard<'static, SourceMemory> {
    static M: OnceLock<std::sync::Mutex<SourceMemory>> = OnceLock::new();
    M.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

/// Reads a file from disk, or reuses what was kept of it if it has not changed.
fn load_kept(root: &FsRoot, id: FileId) -> FileResult<Bytes> {
    let stamp = || -> Option<(PathBuf, u64, std::time::SystemTime)> {
        let path = root.resolve(id.vpath()).ok()?;
        let m = std::fs::metadata(&path).ok().filter(|m| m.is_file())?;
        Some((path, m.len(), m.modified().ok()?))
    };
    let Some((path, len, modified)) = stamp() else { return root.load(id.vpath()) };
    if let Some(k) = file_memory().disk.get(&path).filter(|k| k.len == len && k.modified == modified) {
        return Ok(k.bytes.clone());
    }
    let bytes = root.load(id.vpath())?;
    // Written while being read, or just now (a second write could carry the same date): not kept.
    let settled = modified.elapsed().is_ok_and(|age| age > std::time::Duration::from_millis(50));
    if settled && bytes.len() as u64 == len {
        let mut m = file_memory();
        if let Some(old) = m.disk.remove(&path) {
            m.total -= old.bytes.len();
        }
        m.make_room(bytes.len());
        m.disk.insert(path, Kept { len, modified, bytes: bytes.clone() });
    }
    Ok(bytes)
}

struct ProjectLoader {
    root: FsRoot,
    overlay: HashMap<String, String>,
}

impl FileLoader for ProjectLoader {
    fn load(&self, id: FileId) -> FileResult<Bytes> {
        match id.root() {
            VirtualRoot::Project => {
                if let Some(text) = self.overlay.get(id.vpath().get_without_slash()) {
                    return Ok(Bytes::new(text.clone().into_bytes()));
                }
                load_kept(&self.root, id)
            }
            VirtualRoot::Package(spec) if spec.namespace == "preview" => {
                if let Some(b) = file_memory().published.get(&id) {
                    return Ok(b.clone());
                }
                let bytes = shared().packages.obtain(spec)?.load(id.vpath())?;
                let mut m = file_memory();
                m.make_room(bytes.len());
                m.published.insert(id, bytes.clone());
                Ok(bytes)
            }
            VirtualRoot::Package(spec) => load_kept(&shared().packages.obtain(spec)?, id),
        }
    }
}

/// Fonts of the project's `fonts/` folder, added to the system's.
struct ProjectFonts {
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
    base: usize,
}

type FontSignature = Vec<(PathBuf, u64, u128)>;
type FontCache = std::collections::HashMap<PathBuf, (FontSignature, Option<Arc<ProjectFonts>>)>;

/// Project fonts already parsed: as long as the files in `fonts/` do not change (name, size, date),
/// they are neither read nor parsed again at each compilation.
fn font_cache() -> &'static std::sync::Mutex<FontCache> {
    static C: OnceLock<std::sync::Mutex<FontCache>> = OnceLock::new();
    C.get_or_init(Default::default)
}

fn font_files(dir: &Path) -> FontSignature {
    let mut sig: FontSignature = walkdir::WalkDir::new(dir)
        .max_depth(3)
        .into_iter()
        .flatten()
        .filter(|e| {
            let ext = e.path().extension().and_then(|x| x.to_str()).map(|x| x.to_ascii_lowercase()).unwrap_or_default();
            e.file_type().is_file() && matches!(ext.as_str(), "ttf" | "otf" | "ttc" | "otc")
        })
        .map(|e| {
            let m = e.metadata().ok();
            let t = m.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
            (e.path().to_path_buf(), m.map(|m| m.len()).unwrap_or(0), t)
        })
        .collect();
    sig.sort();
    sig
}

fn load_project_fonts(root: &Path) -> Option<Arc<ProjectFonts>> {
    let dir = root.join("fonts");
    if !dir.is_dir() {
        return None;
    }
    let sig = font_files(&dir);
    if let Some((old, cached)) = font_cache().lock().ok()?.get(root) {
        if *old == sig {
            return cached.clone();
        }
    }
    let loaded = parse_project_fonts(&sig).map(Arc::new);
    if let Ok(mut c) = font_cache().lock() {
        c.insert(root.to_path_buf(), (sig, loaded.clone()));
    }
    loaded
}

fn parse_project_fonts(sig: &FontSignature) -> Option<ProjectFonts> {
    let mut fonts = vec![];
    for (path, _, _) in sig {
        if let Ok(data) = std::fs::read(path) {
            fonts.extend(Font::iter(Bytes::new(data)));
        }
    }
    if fonts.is_empty() {
        return None;
    }
    let base_book: &FontBook = shared().fonts.book();
    let mut book = base_book.clone();
    let mut base = 0;
    while base_book.info(base).is_some() {
        base += 1;
    }
    for f in &fonts {
        book.push(f.info().clone());
    }
    Some(ProjectFonts { book: LazyHash::new(book), fonts, base })
}

/// Available font families: (name, comes from the project's fonts/ folder).
pub fn font_families(root: &Path) -> Vec<(String, bool)> {
    let mut out: Vec<(String, bool)> = shared().fonts.book().families().map(|(n, _)| (n.to_string(), false)).collect();
    if let Some(pf) = load_project_fonts(root) {
        for f in &pf.fonts {
            let n = f.info().family.clone();
            if let Some(e) = out.iter_mut().find(|(x, _)| x.eq_ignore_ascii_case(&n)) {
                e.1 = true;
            } else {
                out.push((n, true));
            }
        }
    }
    out.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
    out.dedup_by(|a, b| a.0 == b.0);
    out
}

pub struct ProjectWorld {
    project_fonts: Option<Arc<ProjectFonts>>,
    main: FileId,
    files: FileStore<ProjectLoader>,
    root: PathBuf,
    /// Texts of THIS compilation: they no longer move, even if typing goes on (clicks in the preview, tooltips…).
    sources: std::sync::Mutex<HashMap<FileId, Source>>,
    /// Other files read by THIS compilation (images, bibliographies, data).
    data: std::sync::Mutex<std::collections::HashSet<FileId>>,
    time: Time,
    /// Compilation to HTML (Word and Excel exports): `html.*` functions allowed.
    html: bool,
    /// Slides in steps written once, complete (`diapo.typ`, `typhiv-complet`).
    reading: bool,
}

impl ProjectWorld {
    pub fn new(root: &Path, main_rel: &str, overlay: HashMap<String, String>) -> Result<Self> {
        let vpath = VirtualPath::new(main_rel)
            .map_err(|e| Error::msg(format!("Chemin du fichier principal invalide : {e}")))?;
        let main = RootedPath::new(VirtualRoot::Project, vpath).intern();
        Ok(Self {
            project_fonts: load_project_fonts(root),
            main,
            files: FileStore::new(ProjectLoader { root: FsRoot::new(root.to_path_buf()), overlay }),
            root: root.to_path_buf(),
            sources: Default::default(),
            data: Default::default(),
            time: Time::system(),
            html: false,
            reading: false,
        })
    }

    /// Accessible PDF: each slide once. Not with kept annotations, which follow the page numbers; ordinary documents do not change.
    pub(crate) fn for_reading(mut self) -> Self {
        self.reading = self.root.join(crate::slides::DIAPO_FILE).exists() && !crate::engine::LAYER_FILES.iter().any(|f| self.root.join(f).exists());
        self
    }

    pub(crate) fn for_html(mut self) -> Self {
        self.html = true;
        self
    }

    /// In-memory contents given to the compilation (instead of those on disk).
    pub fn overlay(&self) -> &HashMap<String, String> {
        &self.files.loader().overlay
    }

    /// Parsed text of a file, starting from the last known parse.
    fn load_source(&self, id: FileId) -> FileResult<Source> {
        let bytes = self.files.file(id)?;
        let raw: &[u8] = &bytes;
        let Ok(text) = std::str::from_utf8(raw.strip_prefix(b"\xef\xbb\xbf").unwrap_or(raw)) else {
            return self.files.source(id); // not text: Typst's usual error
        };
        let home = if matches!(id.root(), VirtualRoot::Project) { self.root.clone() } else { PathBuf::new() };
        let known = source_memory().get(&(home.clone(), id)).cloned();
        let source = match known {
            Some(s) if s.text() == text => return Ok(s),
            Some(mut s) => {
                s.replace(text);
                s
            }
            None => Source::new(id, text.to_string()),
        };
        let mut m = source_memory();
        if m.len() >= KEEP_MAX_SOURCES {
            m.clear();
        }
        m.insert((home, id), source.clone());
        Ok(source)
    }

    /// Project files Typst read (main document, `#include`, `#import`, bibliographies, data, images).
    pub fn read_files(&self) -> Vec<String> {
        let mut ids: Vec<FileId> = self.sources.lock().unwrap_or_else(|e| e.into_inner()).keys().copied().collect();
        ids.extend(self.data.lock().unwrap_or_else(|e| e.into_inner()).iter().copied());
        let mut out: Vec<String> = ids.into_iter().filter(|id| matches!(id.root(), VirtualRoot::Project)).map(file_label).collect();
        out.sort();
        out.dedup();
        out
    }

    /// Identifier of a project file from its relative path (`a/b.typ`).
    pub fn project_file(&self, rel: &str) -> Option<FileId> {
        let vpath = VirtualPath::new(rel).ok()?;
        Some(RootedPath::new(VirtualRoot::Project, vpath).intern())
    }
}

impl World for ProjectWorld {
    fn library(&self) -> &LazyHash<Library> {
        let complete = || [(typst::foundations::Str::from("typhiv-complet"), "1".into_value())].into_iter().collect::<typst::foundations::Dict>();
        if self.reading {
            static READING: OnceLock<LazyHash<Library>> = OnceLock::new();
            return READING.get_or_init(|| LazyHash::new(Library::builder().with_inputs(complete()).build()));
        }
        if self.html {
            static HTML: OnceLock<LazyHash<Library>> = OnceLock::new();
            return HTML.get_or_init(|| {
                use typst::foundations::{NativeElement, Smart, Target};
                use typst::layout::{Abs, BlockElem, LayoutElem};
                let mut lib = <Library as typst::LibraryExt>::builder().with_features([typst::Feature::Html].into_iter().collect()).with_inputs(complete()).build();
                // `layout(…)` (diagrams, videos): typst-html does nothing with it; here, a drawing as wide as the
                // text.
                lib.rules.register::<LayoutElem>(Target::Html, |elem, _, _| Ok(typst_html::FrameElem::new(BlockElem::new().with_width(Smart::Custom(Abs::pt(450.0).into())).with_body(Some(typst::layout::BlockBody::Content(elem.clone().pack()))).pack()).pack()));
                LazyHash::new(lib)
            });
        }
        &shared().library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        match &self.project_fonts {
            Some(p) => &p.book,
            None => shared().fonts.book(),
        }
    }

    fn main(&self) -> FileId {
        self.main
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if let Some(s) = self.sources.lock().unwrap_or_else(|e| e.into_inner()).get(&id) {
            return Ok(s.clone());
        }
        let source = self.load_source(id)?;
        Ok(self.sources.lock().unwrap_or_else(|e| e.into_inner()).entry(id).or_insert(source).clone())
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        let bytes = self.files.file(id)?;
        self.data.lock().unwrap_or_else(|e| e.into_inner()).insert(id);
        Ok(bytes)
    }

    fn font(&self, index: usize) -> Option<Font> {
        if let Some(p) = &self.project_fonts {
            if index >= p.base {
                return p.fonts.get(index - p.base).cloned();
            }
        }
        shared().fonts.font(index)
    }

    fn today(&self, offset: Option<Duration>) -> Option<Datetime> {
        self.time.today(offset)
    }
}

impl IdeWorld for ProjectWorld {
    fn upcast(&self) -> &dyn World {
        self
    }
}

/// Readable label of a file: relative path for the project, `@preview/x:1.0/lib.typ` for a package.
pub fn file_label(id: FileId) -> String {
    match id.root() {
        VirtualRoot::Project => id.vpath().get_without_slash().to_string(),
        VirtualRoot::Package(spec) => format!("{}/{}", spec, id.vpath().get_without_slash()),
    }
}

#[allow(dead_code)]
fn _assert_send_sync() {
    fn is<T: Send + Sync>() {}
    is::<ProjectWorld>();
    let _ = FileError::IsDirectory;
}

// ───────────── Typst packages in advance (offline mode) ─────────────

/// Popular packages offered for download in advance (the latest version is resolved when clicking).
pub const POPULAR_PACKAGES: &[&str] = &[
    "@preview/cetz", "@preview/fletcher", "@preview/touying", "@preview/polylux", "@preview/codly",
    "@preview/showybox", "@preview/gentle-clues", "@preview/ctheorems", "@preview/physica",
    "@preview/unify", "@preview/tablex", "@preview/tablem", "@preview/mitex", "@preview/lilaq",
    "@preview/pinit", "@preview/algorithmic", "@preview/glossarium", "@preview/hydra",
];

#[derive(Debug, Clone, serde::Serialize)]
pub struct PackageFetch {
    pub spec: String,
    pub ok: bool,
    /// already on the computer before the request
    pub cached: bool,
    pub error: Option<String>,
}

/// `@namespace/name:version` packages mentioned in a Typst text.
pub fn packages_in(text: &str) -> Vec<typst_syntax::package::PackageSpec> {
    use typst_syntax::{parse, LinkedNode, SyntaxKind};
    let root = parse(text);
    let mut out = vec![];
    fn walk(n: &LinkedNode, text: &str, out: &mut Vec<typst_syntax::package::PackageSpec>) {
        if n.kind() == SyntaxKind::Str {
            let s = text[n.range()].trim_matches('"');
            if s.starts_with('@') {
                if let Ok(spec) = s.parse() {
                    out.push(spec);
                }
            }
        }
        for c in n.children() {
            walk(&c, text, out);
        }
    }
    walk(&LinkedNode::new(&root), text, &mut out);
    out
}

fn all_typ_texts(dir: &Path, out: &mut Vec<String>) {
    for e in walkdir::WalkDir::new(dir).into_iter().filter_map(|e| e.ok()) {
        if e.file_type().is_file() && e.path().extension().is_some_and(|x| x == "typ") {
            if let Ok(t) = std::fs::read_to_string(e.path()) {
                out.push(t);
            }
        }
    }
}

/// Downloads (if needed) the packages used by the project and their dependencies, plus optionally the popular list.
pub fn prefetch_packages(root: Option<&Path>, popular: bool) -> Vec<PackageFetch> {
    use std::collections::{HashSet, VecDeque};
    use typst_syntax::package::{PackageSpec, VersionlessPackageSpec};
    let sh = shared();
    let mut queue: VecDeque<PackageSpec> = VecDeque::new();
    if let Some(r) = root {
        let mut texts = vec![];
        all_typ_texts(r, &mut texts);
        for t in texts {
            queue.extend(packages_in(&t));
        }
    }
    let mut report = vec![];
    if popular {
        for name in POPULAR_PACKAGES {
            let Ok(v) = name.parse::<VersionlessPackageSpec>() else { continue };
            match sh.packages.latest_version(&v) {
                Ok(ver) => queue.push_back(v.at(ver)),
                Err(e) => report.push(PackageFetch { spec: name.to_string(), ok: false, cached: false, error: Some(e.to_string()) }),
            }
        }
    }
    let mut seen: HashSet<String> = HashSet::new();
    while let Some(spec) = queue.pop_front() {
        let key = spec.to_string();
        if !seen.insert(key.clone()) || seen.len() > 400 {
            continue;
        }
        let cached = sh.packages.data().and_then(|d| d.obtain(&spec)).is_some() || sh.packages.cache().and_then(|c| c.obtain(&spec)).is_some();
        match sh.packages.obtain(&spec) {
            Ok(fs) => {
                let mut texts = vec![];
                all_typ_texts(fs.path(), &mut texts);
                for t in texts {
                    queue.extend(packages_in(&t));
                }
                report.push(PackageFetch { spec: key, ok: true, cached, error: None });
            }
            Err(e) => report.push(PackageFetch { spec: key, ok: false, cached: false, error: Some(e.to_string()) }),
        }
    }
    report
}
