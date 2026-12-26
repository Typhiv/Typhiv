//! Conversions: Word, Excel, PowerPoint, PDF, LaTeX → Typst project; document → PowerPoint, Word, Excel (core: `convert`).
use super::*;
use typhive_core::convert::{self, Exported, Report, Slides};

/// Creates a new folder in `parent`; the original file is only read.
#[tauri::command]
pub async fn convert_import(file: String, parent: String, name: String, clean: bool, lang: String) -> Result<Report> {
    blocking(move || {
        std::fs::create_dir_all(&parent)?;
        convert::import(Path::new(&file), Path::new(&parent), &name, clean, &lang)
    })
    .await
}

/// `kind`: pptx, docx or xlsx. `slides` and `notes`: PowerPoint only. `model`: Word template (docx).
#[tauri::command]
pub async fn convert_export(app: AppHandle, request: CompileRequest, state: S<'_>, dest: String, kind: String, slides: Slides, notes: bool, lang: String, model: Option<String>) -> Result<Exported> {
    let st = state.inner().clone();
    blocking(move || {
        let to = Path::new(&dest);
        match kind.as_str() {
            "pptx" => cmd_video::with(&app, &st, &request.root, |v| convert::export_pptx(&request, to, slides, notes, v)),
            "docx" => convert::export_docx(&request, to, &lang, model.as_deref().map(Path::new)),
            _ => convert::export_xlsx(&request, to, &lang),
        }
    })
    .await
}
