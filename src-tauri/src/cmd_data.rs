//! Data tables (Excel, CSV): charts and mail merge; accessible PDF; reference map.
use super::*;
use std::sync::atomic::{AtomicBool, Ordering};
use typhive_core::access::AccessReport;
use typhive_core::data::{self, DataTable};
use typhive_core::merge::{self, MergeReport};
use typhive_core::refmap::RefMap;

#[tauri::command]
pub async fn table_read(file: String, sheet: Option<String>, lang: String) -> Result<DataTable> {
    blocking(move || data::read(Path::new(&file), sheet.as_deref(), &lang)).await
}

/// Table pasted from Excel or written by hand.
#[tauri::command]
pub async fn table_paste(text: String) -> Result<DataTable> {
    blocking(move || data::from_text(&text)).await
}

/// Adds `graphiques.typ` to the project if it is not there. True if it has just been added.
#[tauri::command]
pub async fn charts_helper(root_path: String) -> Result<bool> {
    blocking(move || typhive_core::slides::ensure_charts(&root(&root_path))).await
}

/// Preview of a chart in SVG (nothing is written in the project).
#[tauri::command]
pub async fn chart_preview(state: S<'_>, root_path: String, code: String, csv: String) -> Result<cmd_document::Sticker> {
    let st = state.inner().clone();
    blocking(move || st.engine.chart_svg(&root_path, &code, &csv).map(|(svg, width, height)| cmd_document::Sticker { svg, width, height, pad: 0.0 })).await
}

/// What is missing for an accessible PDF (PDF/UA).
#[tauri::command]
pub async fn access_check(state: S<'_>, request: CompileRequest) -> Result<AccessReport> {
    let st = state.inner().clone();
    blocking(move || st.engine.access_check(&request)).await
}

/// Figures, tables, formulas and headings, and the parts that refer to them.
#[tauri::command]
pub async fn ref_map(root_path: String, main: String, overrides: std::collections::HashMap<String, String>) -> Result<RefMap> {
    blocking(move || Ok(typhive_core::refmap::build(&root(&root_path), &main, &overrides))).await
}

#[derive(serde::Serialize)]
pub struct MergeInfo {
    table: DataTable,
    /// Columns the document uses.
    used: Vec<String>,
    /// Name of the PDF of each row.
    names: Vec<String>,
}

/// Mail merge: the table, the columns used by the document, the name of each PDF.
#[tauri::command]
pub async fn merge_info(request: CompileRequest, file: String, sheet: Option<String>, pattern: String, lang: String) -> Result<MergeInfo> {
    blocking(move || {
        let table = data::read(Path::new(&file), sheet.as_deref(), &lang)?;
        let used = merge::used_columns(&request, &table)?;
        let names = merge::names(&table, &(0..table.rows.len()).collect::<Vec<_>>(), &pattern);
        Ok(MergeInfo { table, used, names })
    })
    .await
}

/// Preview of the document filled in with a row of the table (in memory). Unreadable table: the document as it is
/// written.
#[tauri::command]
pub async fn merge_compile(state: S<'_>, request: CompileRequest, file: String, sheet: Option<String>, row: usize, lang: String) -> Result<typhive_core::engine::CompileOutput> {
    let st = state.inner().clone();
    blocking(move || {
        let filled = data::read(Path::new(&file), sheet.as_deref(), &lang).and_then(|t| Ok(merge::Letter::new(&request, &t)?.fill(&merge::row(&t, row)).0));
        Ok(st.engine.compile(&filled.unwrap_or(request)))
    })
    .await
}

static STOP: AtomicBool = AtomicBool::new(false);

/// One PDF per chosen row, in a new folder. Progress is sent through the `merge-step` event.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn merge_run(app: AppHandle, request: CompileRequest, file: String, sheet: Option<String>, rows: Vec<usize>, parent: String, folder: String, pattern: String, lang: String) -> Result<MergeReport> {
    STOP.store(false, Ordering::SeqCst);
    blocking(move || {
        let table = data::read(Path::new(&file), sheet.as_deref(), &lang)?;
        merge::run(&request, &table, &rows, Path::new(&parent), &folder, &pattern, |done, total| {
            let _ = app.emit("merge-step", (done, total));
            !STOP.load(Ordering::SeqCst)
        })
    })
    .await
}

#[tauri::command]
pub async fn merge_stop() -> Result<()> {
    STOP.store(true, Ordering::SeqCst);
    Ok(())
}
