use crate::commands::CommandError;
use crate::db::{
    import_csv::{CsvImportSummary, ExportResult, ImportPreview, ImportResult, UndoImportResult},
    Database,
};
use crate::services::import_csv;
use tauri::State;

#[tauri::command]
pub fn preview_klockoradar_csv(
    db: State<'_, Database>,
    path: String,
    mode: String,
) -> Result<ImportPreview, CommandError> {
    Ok(import_csv::preview_klockoradar_csv(&db, path, mode)?)
}

#[tauri::command]
pub fn import_klockoradar_csv(
    db: State<'_, Database>,
    path: String,
    location_id: Option<i64>,
    mode: String,
) -> Result<ImportResult, CommandError> {
    Ok(import_csv::import_klockoradar_csv(&db, path, location_id, mode)?)
}

#[tauri::command]
pub fn undo_csv_import(
    db: State<'_, Database>,
    purchase_id: i64,
) -> Result<UndoImportResult, CommandError> {
    Ok(import_csv::undo_csv_import(&db, purchase_id)?)
}

#[tauri::command]
pub fn export_klockoradar_csv(
    db: State<'_, Database>,
    path: String,
    mode: String,
) -> Result<ExportResult, CommandError> {
    Ok(import_csv::export_klockoradar_csv(&db, path, mode)?)
}

#[tauri::command]
pub fn list_csv_imports(db: State<'_, Database>) -> Result<Vec<CsvImportSummary>, CommandError> {
    Ok(import_csv::list_csv_imports(&db)?)
}
