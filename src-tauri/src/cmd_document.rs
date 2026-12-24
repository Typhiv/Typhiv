//! Commandes du document : compilation, aperçu, export, liens aperçu ⇄ code, outils (polices, images, commentaires),
//! bibliographie, sauvegardes locales.
use super::*;

#[tauri::command]
pub async fn rename_label(root_path: String, old: String, new: String) -> Result<Vec<String>> {
    blocking(move || project::rename_label(&root(&root_path), &old, &new)).await
}

#[tauri::command]
pub async fn rename_symbol(root_path: String, old: String, new: String) -> Result<Vec<String>> {
    blocking(move || project::rename_symbol(&root(&root_path), &old, &new)).await
}

/// Ajoute `diapo.typ` (notes du présentateur, apparition pas à pas) au projet s'il n'y est pas. Vrai : il vient d'être écrit.
#[tauri::command]
pub async fn slides_helper(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::ensure_diapo(&root(&root_path))).await
}

/// Ajoute `schemas.typ` (schémas tout faits) au projet s'il n'y est pas. Vrai s'il vient d'être ajouté.
#[tauri::command]
pub async fn schemas_helper(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::ensure_schemas(&root(&root_path))).await
}

/// Aperçu d'un schéma en SVG (rien n'est écrit dans le projet).
#[tauri::command]
pub async fn schema_preview(state: S<'_>, root_path: String, code: String) -> Result<Sticker> {
    let st = state.inner().clone();
    blocking(move || st.engine.schema_svg(&root_path, &code).map(|(svg, width, height)| Sticker { svg, width, height, pad: 0.0 })).await
}

/// Annotations gardées du projet (`annotations.json`), ou rien.
#[tauri::command]
pub async fn annotations_read(root_path: String) -> Result<Option<String>> {
    blocking(move || typhive_core::slides::read_annotations(&root(&root_path))).await
}

/// Range dans le dossier `annotations` un calque encore à la racine du projet (avant la 0.6.1). `true` : déplacé.
#[tauri::command]
pub async fn annotations_tidy(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::tidy_annotations(&root(&root_path))).await
}

/// Garde les annotations : `annotations.json` et le calque `annotations.typ`.
#[tauri::command]
pub async fn annotations_write(root_path: String, json: String) -> Result<()> {
    blocking(move || typhive_core::slides::write_annotations(&root(&root_path), &json)).await
}

#[derive(serde::Serialize)]
pub struct Sticker {
    svg: String,
    width: f64,
    height: f64,
    /// Marge autour de l'encadré dans l'image (pour ne pas couper un indice ou un exposant).
    pad: f64,
}

/// Une annotation Typst seule, en SVG (rien n'est écrit dans le projet).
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

/// « Réessayer » : le document avait fait relancer Typhiv (voir `guard`), l'utilisateur le redemande.
#[tauri::command]
pub async fn compile_retry(root_path: String) -> Result<()> {
    typhive_core::guard::retry(&root_path);
    Ok(())
}

/// Compilation d'essai des modifications proposées par l'IA, avant de les accepter (l'aperçu n'est pas touché).
#[tauri::command]
pub async fn check_compile(state: S<'_>, request: CompileRequest) -> Result<CompileOutput> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.check(&request))).await
}

/// Note ajoutée depuis l'écran du présentateur : endroits possibles dans le document (rien n'est écrit).
#[tauri::command]
pub async fn note_spots(request: CompileRequest, first: usize, last: usize) -> Result<typhive_core::note_spot::NoteSpots> {
    blocking(move || typhive_core::note_spot::note_spots(&request, first, last)).await
}

/// Essai en mémoire d'un de ces endroits : « ok », « error » ou « moved ».
#[tauri::command]
pub async fn note_fits(request: CompileRequest, changed: std::collections::HashMap<String, String>, first: usize, last: usize, wanted: bool) -> Result<&'static str> {
    blocking(move || typhive_core::note_spot::note_fits(&request, changed, first, last, wanted)).await
}

/// Image d'une page (PNG en base64) et nombre de pages, modifications proposées comprises.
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

/// Garde l'aperçu de la dernière compilation de `main` (ouverture instantanée et couverture de l'accueil).
#[tauri::command]
pub async fn preview_save(state: S<'_>, root_path: String, main: String) -> Result<bool> {
    let st = state.inner().clone();
    blocking(move || typhive_core::preview_cache::save(st.store.dir(), &st.engine, &root_path, &main)).await
}

/// Dernier aperçu connu de `main`, montré pendant la première compilation.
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

/// Historique d'un fichier : son texte dans chaque sauvegarde où il est différent.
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

/// Avancement : état et responsable de chaque chapitre suivi.
#[tauri::command]
pub async fn progress_list(root_path: String) -> Result<Vec<typhive_core::progress::Step>> {
    blocking(move || Ok(typhive_core::progress::list(&root(&root_path)))).await
}

/// `state` vide : ne plus suivre ce chapitre. `by` : la personne qui fait ce choix.
#[tauri::command]
pub async fn progress_set(root_path: String, path: String, state: String, who: String, by: String) -> Result<Vec<typhive_core::progress::Step>> {
    blocking(move || typhive_core::progress::set(&root(&root_path), &path, &state, &who, &by, chrono::Utc::now())).await
}

/// Relecture : corrections proposées, en attente d'une décision.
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

/// Bulle des paramètres d'un appel de fonction, au caractère `pos` (compté en caractères JavaScript) du texte de l'éditeur.
#[tauri::command]
pub async fn signature_help(state: S<'_>, root_path: String, file: String, text: String, pos: usize) -> Result<Option<typhive_core::signature::Signature>> {
    let st = state.inner().clone();
    // L'éditeur compte en unités UTF-16 ; Typst en octets.
    let byte = text.char_indices().scan(0usize, |u, (b, c)| { let here = *u; *u += c.len_utf16(); Some((here, b)) }).find(|(u, _)| *u >= pos).map(|(_, b)| b).unwrap_or(text.len());
    blocking(move || Ok(st.engine.signature(&root_path, &file, &text, byte))).await
}

#[tauri::command]
pub async fn definition_at(state: S<'_>, root_path: String, file: String, line: usize, column: usize) -> Result<Option<typhive_core::engine::JumpTarget>> {
    let st = state.inner().clone();
    blocking(move || Ok(st.engine.definition(&root_path, &file, line, column))).await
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
    // `direct` (Alt + clic) : l'endroit qui dessine, même à l'intérieur d'une fonction (Typst ne le sait pas toujours, par exemple
    // pour un titre donné entre guillemets : le texte écrit, alors, plutôt que rien).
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
