use crate::commands::{spawn_cmd, CommandError};
use crate::db::{
    import_csv::{CsvImportSummary, ExportResult, ImportPreview, ImportResult, UndoImportResult},
    Database,
};
use crate::services::import_csv;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub async fn preview_klockoradar_csv(
    app: AppHandle,
    path: String,
    mode: String,
) -> Result<ImportPreview, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        import_csv::preview_klockoradar_csv(&db, path, mode)
    })
    .await
}

#[tauri::command]
pub async fn import_klockoradar_csv(
    app: AppHandle,
    path: String,
    location_id: Option<i64>,
    mode: String,
    received_free: Option<bool>,
) -> Result<ImportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        let result = import_csv::import_klockoradar_csv(&db, path, location_id, mode)?;
        if received_free.unwrap_or(false) {
            if let Some(purchase_id) = result.purchase_id {
                db.with_conn(|conn| crate::db::inventory::mark_purchase_received_free(conn, purchase_id))?;
            }
        }
        Ok::<_, CommandError>(result)
    })
    .await
}

#[tauri::command]
pub async fn undo_csv_import(
    app: AppHandle,
    purchase_id: i64,
) -> Result<UndoImportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        import_csv::undo_csv_import(&db, purchase_id)
    })
    .await
}

#[tauri::command]
pub async fn export_klockoradar_csv(
    app: AppHandle,
    path: String,
    mode: String,
) -> Result<ExportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        import_csv::export_klockoradar_csv(&db, path, mode)
    })
    .await
}

#[tauri::command]
pub fn list_csv_imports(db: State<'_, Database>) -> Result<Vec<CsvImportSummary>, CommandError> {
    Ok(import_csv::list_csv_imports(&db)?)
}
