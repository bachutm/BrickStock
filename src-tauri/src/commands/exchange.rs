use crate::commands::CommandError;
use crate::db::{
    import_csv::{ExportResult, ImportPreview, ImportResult},
    Database,
};
use crate::services::exchange;
use tauri::State;

#[tauri::command]
pub fn export_rebrickable_csv(
    db: State<'_, Database>,
    path: String,
    mode: String,
) -> Result<ExportResult, CommandError> {
    Ok(exchange::export_rebrickable_csv(&db, path, mode)?)
}

#[tauri::command]
pub fn preview_rebrickable_csv(
    db: State<'_, Database>,
    path: String,
    mode: String,
) -> Result<ImportPreview, CommandError> {
    Ok(exchange::preview_rebrickable_csv(&db, path, mode)?)
}

#[tauri::command]
pub fn import_rebrickable_csv(
    db: State<'_, Database>,
    path: String,
    location_id: Option<i64>,
    mode: String,
) -> Result<ImportResult, CommandError> {
    Ok(exchange::import_rebrickable_csv(&db, path, location_id, mode)?)
}

#[tauri::command]
pub fn export_bricklink_xml(
    db: State<'_, Database>,
    path: String,
    mode: String,
) -> Result<ExportResult, CommandError> {
    Ok(exchange::export_bricklink_xml(&db, path, mode)?)
}

#[tauri::command]
pub fn preview_bricklink_xml(
    db: State<'_, Database>,
    path: String,
    mode: String,
) -> Result<ImportPreview, CommandError> {
    Ok(exchange::preview_bricklink_xml(&db, path, mode)?)
}

#[tauri::command]
pub fn import_bricklink_xml(
    db: State<'_, Database>,
    path: String,
    location_id: Option<i64>,
    mode: String,
) -> Result<ImportResult, CommandError> {
    Ok(exchange::import_bricklink_xml(&db, path, location_id, mode)?)
}
