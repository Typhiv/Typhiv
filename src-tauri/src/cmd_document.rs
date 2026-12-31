//! Document commands: compilation, preview, export, preview ⇄ code links, tools (fonts, images, comments),
//! bibliography, local backups.
use super::*;

#[tauri::command]
pub async fn rename_label(root_path: String, old: String, new: String) -> Result<Vec<String>> {
    blocking(move || project::rename_label(&root(&root_path), &old, &new)).await
}

#[tauri::command]
pub async fn rename_symbol(root_path: String, old: String, new: String) -> Result<Vec<String>> {
    blocking(move || project::rename_symbol(&root(&root_path), &old, &new)).await
}

/// Adds `diapo.typ` (speaker notes, step-by-step reveal) to the project if it is not there. True: it was just written.
#[tauri::command]
pub async fn slides_helper(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::ensure_diapo(&root(&root_path))).await
}

/// Opening a project: brings up to date the slide files Typhiv wrote and nobody edited. True: a file changed.
#[tauri::command]
pub async fn slides_renew(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::renew(&root(&root_path))).await
}

/// Adds to the project the file drawing a diagram (`schema/cycle.typ`), if it is not there.
#[tauri::command]
pub async fn schemas_helper(root_path: String, name: String) -> Result<typhive_core::slides::SchemaFile> {
    blocking(move || typhive_core::slides::ensure_schema(&root(&root_path), &name)).await
}

/// Preview of a diagram as SVG (nothing is written in the project).
#[tauri::command]
pub async fn schema_preview(state: S<'_>, root_path: String, code: String) -> Result<Sticker> {
    let st = state.inner().clone();
    blocking(move || st.engine.schema_svg(&root_path, &code).map(|(svg, width, height)| Sticker { svg, width, height, pad: 0.0 })).await
}

/// Annotations kept in the project (`annotations.json`), or nothing.
#[tauri::command]
pub async fn annotations_read(root_path: String) -> Result<Option<String>> {
    blocking(move || typhive_core::slides::read_annotations(&root(&root_path))).await
}

/// Moves a layer still at the project root (before 0.6.1) into the `annotations` folder. `true`: moved.
#[tauri::command]
pub async fn annotations_tidy(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::tidy_annotations(&root(&root_path))).await
}

/// Keeps the annotations: `annotations.json` and the layer `annotations.typ`.
#[tauri::command]
pub async fn annotations_write(root_path: String, json: String) -> Result<()> {
    blocking(move || typhive_core::slides::write_annotations(&root(&root_path), &json)).await
}

#[derive(serde::Serialize)]
pub struct Sticker {
    pub svg: String,
    pub width: f64,
    pub height: f64,
    /// Margin around the box in the image (so as not to cut a subscript or an exponent).
    pub pad: f64,
}

/// A single Typst annotation, as SVG (nothing is written in the project).
#[tauri::command]
pub async fn annotation_preview(state: S<'_>, root_path: String, code: String, width: Option<f64>, size: Option<f64>) -> Result<Sticker> {
    let st = state.inner().clone();
    blocking(move || st.engine.sticker_svg(&root_path, &code, width, size).map(|(svg, width, height, pad)| Sticker { svg, width, height, pad })).await
}

#[tauri::command]
pub async fn compile(state: S<'_>, request: CompileRequest) -> Result<CompileOutput> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.compile(&request))).await
}

/// "Try again": the document had made Typhiv restart (see `guard`), the user asks for it again.
#[tauri::command]
pub async fn compile_retry(root_path: String) -> Result<()> {
    typhive_core::guard::retry(&root_path);
    Ok(())
}

/// Trial compilation of the changes suggested by the AI, before accepting them (the preview is untouched).
#[tauri::command]
pub async fn check_compile(state: S<'_>, request: CompileRequest) -> Result<CompileOutput> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.check(&request))).await
}

/// Note added from the presenter screen: possible places in the document (nothing is written).
#[tauri::command]
pub async fn note_spots(request: CompileRequest, first: usize, last: usize) -> Result<typhive_core::note_spot::NoteSpots> {
    blocking(move || typhive_core::note_spot::note_spots(&request, first, last)).await
}

/// In-memory trial of one of these places: "ok", "error" or "moved".
#[tauri::command]
pub async fn note_fits(request: CompileRequest, changed: std::collections::HashMap<String, String>, first: usize, last: usize, wanted: bool) -> Result<&'static str> {
    blocking(move || typhive_core::note_spot::note_fits(&request, changed, first, last, wanted)).await
}

/// Rendering of a suggested change, before accepting it (hover in the editor).
#[tauri::command]
pub async fn proposal_view(state: S<'_>, request: CompileRequest, file: String, from: usize, to: usize, page: Option<usize>, width_px: u32) -> Result<typhive_core::engine::ProposalView> {
    let st = state.inner().clone();
    blocking(move || st.engine.proposal_view(&request, &file, from, to, page, width_px)).await
}

/// Two versions compared page by page, in pictures (`git:<commit>`, `backup:<name>`, or empty: today).
#[tauri::command]
pub async fn compare_versions(state: S<'_>, request: CompileRequest, old: String, new: String) -> Result<typhive_core::visual_diff::VisualDiff> {
    let st = state.inner().clone();
    blocking(move || st.engine.compare_versions(st.store.dir(), &request, &old, &new)).await
}

/// Page of one of the versions being compared.
#[tauri::command]
pub async fn compared_page(state: S<'_>, root_path: String, old: bool, page: usize, width_px: u32) -> Result<Option<typhive_core::engine::RenderedPage>> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.compared_page(&root_path, old, page, width_px))).await
}

/// Comparison window closed.
#[tauri::command]
pub async fn compare_close(state: S<'_>) -> Result<()> {
    let st = state.inner().clone();
    blocking(move || { st.engine.compare_close(); Ok(()) }).await
}

/// Image of a page (PNG in base64) and number of pages, suggested changes included.
#[tauri::command]
pub async fn page_image(state: S<'_>, request: CompileRequest, page: usize) -> Result<(String, usize)> {
    let st = state.inner().clone();
    blocking(move || st.engine.page_image(&request, page)).await
}

#[tauri::command]
pub async fn render_page(state: S<'_>, root_path: String, index: usize, hash: String, width_px: u32) -> Result<Option<RenderedPage>> {
    let state = state.inner().clone();
    blocking(move || {
        let h = u64::from_str_radix(&hash, 16).map_err(|_| Error::msg("Empreinte de page invalide"))?;
        Ok(state.engine.render_page(&root_path, index, h, width_px))
    })
    .await
}

/// Keeps the preview of the last compilation of `main` (instant opening and home page cover).
#[tauri::command]
pub async fn preview_save(state: S<'_>, root_path: String, main: String) -> Result<bool> {
    let st = state.inner().clone();
    blocking(move || typhive_core::preview_cache::save(st.store.dir(), &st.engine, &root_path, &main)).await
}

/// Last known preview of `main`, shown during the first compilation.
#[tauri::command]
pub async fn preview_cached(state: S<'_>, root_path: String, main: String) -> Result<Option<typhive_core::preview_cache::Cached>> {
    let st = state.inner().clone();
    blocking(move || Ok(typhive_core::preview_cache::load(st.store.dir(), &root(&root_path), &main))).await
}

#[tauri::command]
pub async fn export_pdf(state: S<'_>, request: CompileRequest, dest: String) -> Result<u64> {
    let st = state.inner().clone();
    blocking(move || st.engine.export_pdf(&request, Path::new(&dest))).await
}

#[tauri::command]
pub async fn export_pages(state: S<'_>, request: CompileRequest, dest: String, format: String, ppi: u32) -> Result<Vec<String>> {
    let st = state.inner().clone();
    blocking(move || st.engine.export(&request, Path::new(&dest), &format, ppi)).await
}

#[tauri::command]
pub async fn grammar_check(text: String, lang: String, url: Option<String>) -> Result<Vec<typhive_core::grammar::GrammarMatch>> {
    let url = url.filter(|u| !u.trim().is_empty()).unwrap_or_else(|| typhive_core::grammar::DEFAULT_URL.to_string());
    typhive_core::grammar::check(url.trim(), &text, &lang).await
}

#[tauri::command]
pub async fn backup_now(state: S<'_>, root_path: String) -> Result<Option<typhive_core::backup::Backup>> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || typhive_core::backup::create(&dir, &root(&root_path))).await
}

/// History of a file: its text in each backup where it differs.
#[tauri::command]
pub async fn backup_versions(state: S<'_>, root_path: String, path: String) -> Result<Vec<typhive_core::backup::FileVersion>> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || typhive_core::backup::versions_of(&dir, &root(&root_path), &path)).await
}

#[tauri::command]
pub async fn backup_list(state: S<'_>, root_path: String) -> Result<Vec<typhive_core::backup::Backup>> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || Ok(typhive_core::backup::list(&dir, &root(&root_path)))).await
}

#[tauri::command]
pub async fn backup_restore(state: S<'_>, root_path: String, id: String) -> Result<usize> {
    let dir = state.store.dir().to_path_buf();
    blocking(move || typhive_core::backup::restore(&dir, &root(&root_path), &id)).await
}

#[tauri::command]
pub async fn prefetch_packages(root_path: Option<String>, popular: bool) -> Result<Vec<typhive_core::world::PackageFetch>> {
    blocking(move || Ok(typhive_core::world::prefetch_packages(root_path.as_deref().map(Path::new), popular))).await
}

#[tauri::command]
pub async fn list_fonts(root_path: String) -> Result<Vec<(String, bool)>> {
    blocking(move || Ok(typhive_core::world::font_families(&root(&root_path)))).await
}

#[tauri::command]
pub async fn check_files(root_path: String) -> Result<Vec<typhive_core::tools::FileIssue>> {
    blocking(move || {
        let r = root(&root_path);
        let main = typhive_core::project::main_file(&r);
        typhive_core::tools::check_files(&r, main.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn reduce_images(root_path: String, min_kb: u64, max_px: u32, quality: u8) -> Result<typhive_core::tools::ReduceReport> {
    blocking(move || typhive_core::tools::reduce_images(&root(&root_path), min_kb * 1024, max_px, quality)).await
}

#[tauri::command]
pub fn save_pasted_image(root_path: String, rel: String, base64: String) -> Result<String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64.as_bytes())
        .map_err(|e| Error::msg(format!("Image illisible : {e}")))?;
    typhive_core::project::save_new_bytes(&root(&root_path), &rel, &bytes)
}

#[tauri::command]
pub async fn scan_comments(root_path: String, overrides: Option<std::collections::HashMap<String, String>>) -> Result<Vec<typhive_core::tools::CommentItem>> {
    blocking(move || typhive_core::tools::scan_comments_with(&root(&root_path), &overrides.unwrap_or_default())).await
}

/// Project label (to write, draft, to review, done).
#[tauri::command]
pub async fn status_get(root_path: String) -> Result<Option<typhive_core::status::Status>> {
    blocking(move || Ok(typhive_core::status::get(&root(&root_path)))).await
}

/// Empty `state`: remove the label. `by`: the person making this choice.
#[tauri::command]
pub async fn status_set(root_path: String, state: String, by: String) -> Result<Option<typhive_core::status::Status>> {
    blocking(move || typhive_core::status::set(&root(&root_path), &state, &by, chrono::Utc::now())).await
}

/// Review: suggested corrections, awaiting a decision.
#[tauri::command]
pub async fn suggestions_list(root_path: String) -> Result<Vec<typhive_core::suggestions::Suggestion>> {
    blocking(move || Ok(typhive_core::suggestions::list(&root(&root_path)))).await
}

#[tauri::command]
pub async fn suggestion_save(root_path: String, suggestion: typhive_core::suggestions::Suggestion) -> Result<()> {
    blocking(move || typhive_core::suggestions::save(&root(&root_path), &suggestion)).await
}

#[tauri::command]
pub async fn suggestion_delete(root_path: String, id: String) -> Result<()> {
    blocking(move || typhive_core::suggestions::remove(&root(&root_path), &id)).await
}

#[tauri::command]
pub async fn outline_document(root_path: String, main: String, overrides: Option<std::collections::HashMap<String, String>>) -> Result<Vec<project::DocHeading>> {
    blocking(move || Ok(project::outline_document(&root(&root_path), &main, &overrides.unwrap_or_default()))).await
}

#[tauri::command]
pub async fn clean_comments(root_path: String, items: Vec<typhive_core::tools::CommentItem>) -> Result<usize> {
    blocking(move || typhive_core::tools::clean_comments(&root(&root_path), &items)).await
}

#[tauri::command]
pub async fn export_clean_zip(root_path: String, dest: String, items: Vec<typhive_core::tools::CommentItem>) -> Result<usize> {
    blocking(move || typhive_core::tools::export_clean_zip(&root(&root_path), Path::new(&dest), &items)).await
}

#[tauri::command]
pub async fn bib_analyze(root_path: String) -> Result<typhive_core::bib::RefReport> {
    blocking(move || typhive_core::bib::analyze(&root(&root_path))).await
}

#[tauri::command]
pub async fn bib_add(root_path: String, file: String, entry: String) -> Result<String> {
    blocking(move || typhive_core::bib::append_bibtex(&root(&root_path), &file, &entry)).await
}

#[tauri::command]
pub async fn bib_doi(doi: String) -> Result<String> {
    typhive_core::bib::fetch_doi(&doi).await
}

#[tauri::command]
pub async fn hover_info(state: S<'_>, root_path: String, file: String, line: usize, column: usize) -> Result<Option<(String, String)>> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.hover(&root_path, &file, line, column))).await
}

/// Parameter tooltip of a function call, at character `pos` (counted in JavaScript characters) of the editor's text.
#[tauri::command]
pub async fn signature_help(state: S<'_>, root_path: String, file: String, text: String, pos: usize) -> Result<Option<typhive_core::signature::Signature>> {
    let st = state.inner().clone();
    // The editor counts in UTF-16 units; Typst in bytes.
    let byte = text.char_indices().scan(0usize, |u, (b, c)| { let here = *u; *u += c.len_utf16(); Some((here, b)) }).find(|(u, _)| *u >= pos).map(|(_, b)| b).unwrap_or(text.len());
    blocking(move || Ok(st.engine.signature(&root_path, &file, &text, byte))).await
}

#[tauri::command]
pub async fn definition_at(state: S<'_>, root_path: String, file: String, line: usize, column: usize) -> Result<Option<typhive_core::engine::JumpTarget>> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.definition(&root_path, &file, line, column))).await
}

/// Slides of the document last compiled (slide sorter).
#[tauri::command]
pub async fn deck_read(state: S<'_>, root_path: String) -> Result<typhive_core::deck::DeckView> {
    let st = state.inner().clone();
    blocking(move || st.engine.deck(&root_path)).await
}

/// What was prepared in the slide sorter: the texts to write (nothing is written). `changes`: effects and order of appearance
/// of some slides; `order`: slides moved, hidden or repeated.
#[tauri::command]
pub async fn deck_arrange(root_path: String, file: String, text: String, changes: Vec<typhive_core::deck_look::Change>, order: Vec<typhive_core::deck::Slot>, makers: typhive_core::deck::Makers, lang: String) -> Result<Vec<typhive_core::deck::Rewrite>> {
    blocking(move || typhive_core::deck_look::prepare(&root(&root_path), &file, &text, &changes, &order, &makers, &lang)).await
}

/// "Split in two", tried in memory: the text to write (nothing is written).
#[tauri::command]
pub async fn deck_cut(request: CompileRequest, page: usize, lang: String) -> Result<typhive_core::deck::Rewrite> {
    blocking(move || typhive_core::deck::cut(&request, page, &lang)).await
}

/// Theme of the presentation: the texts to write (nothing is written). Without a choice, the theme is taken away.
#[tauri::command]
pub async fn theme_plan(request: CompileRequest, choice: Option<typhive_core::theme::Choice>, lang: String) -> Result<Vec<typhive_core::deck::Rewrite>> {
    blocking(move || typhive_core::theme::plan(&request, choice.as_ref(), &lang)).await
}

#[tauri::command]
pub async fn format_typst(text: String) -> Result<String> {
    blocking(move || typhive_core::tools::format_typst(&text)).await
}

#[tauri::command]
pub async fn spell_zones(text: String) -> Result<typhive_core::spell::SpellZones> {
    blocking(move || Ok(typhive_core::spell::zones(&text))).await
}

#[tauri::command]
pub async fn preview_click(state: S<'_>, root_path: String, page: usize, x: f64, y: f64, direct: bool) -> Result<Option<JumpTarget>> {
    let st = state.inner().clone();
    // `direct` (Alt + click): the place that draws, even inside a function (Typst does not always know it, for example
    // for a heading given in quotes: then the written text, rather than nothing).
    blocking(move || Ok(if direct { st.engine.jump_from_click(&root_path, page, x, y).or_else(|| st.engine.jump_to_written(&root_path, page, x, y)) } else { st.engine.jump_to_written(&root_path, page, x, y) })).await
}

#[tauri::command]
pub fn preview_locate(state: S<'_>, root_path: String, file: String, line: usize, column: usize) -> Option<JumpTarget> {
    state.engine.jump_to_preview(&root_path, &file, line, column)
}

#[tauri::command]
pub fn preview_search(state: S<'_>, root_path: String, query: String, case_sensitive: bool) -> Vec<PreviewHit> {
    state.engine.search_preview(&root_path, &query, case_sensitive)
}
