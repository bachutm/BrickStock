use crate::commands::{spawn_cmd, CommandError};
use crate::db::{
    import_csv::{ExportResult, ImportPreview, ImportResult},
    Database,
};
use crate::services::exchange;
use tauri::{AppHandle, Manager};

#[tauri::command]
pub async fn export_rebrickable_csv(
    app: AppHandle,
    path: String,
    mode: String,
) -> Result<ExportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        exchange::export_rebrickable_csv(&db, path, mode)
    })
    .await
}

#[tauri::command]
pub async fn preview_rebrickable_csv(
    app: AppHandle,
    path: String,
    mode: String,
) -> Result<ImportPreview, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        exchange::preview_rebrickable_csv(&db, path, mode)
    })
    .await
}

#[tauri::command]
pub async fn import_rebrickable_csv(
    app: AppHandle,
    path: String,
    location_id: Option<i64>,
    mode: String,
    received_free: Option<bool>,
) -> Result<ImportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        let result = exchange::import_rebrickable_csv(&db, path, location_id, mode)?;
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
pub async fn export_bricklink_xml(
    app: AppHandle,
    path: String,
    mode: String,
) -> Result<ExportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        exchange::export_bricklink_xml(&db, path, mode)
    })
    .await
}

#[tauri::command]
pub async fn preview_bricklink_xml(
    app: AppHandle,
    path: String,
    mode: String,
) -> Result<ImportPreview, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        exchange::preview_bricklink_xml(&db, path, mode)
    })
    .await
}

#[tauri::command]
pub async fn import_bricklink_xml(
    app: AppHandle,
    path: String,
    location_id: Option<i64>,
    mode: String,
    received_free: Option<bool>,
) -> Result<ImportResult, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        let result = exchange::import_bricklink_xml(&db, path, location_id, mode)?;
        if received_free.unwrap_or(false) {
            if let Some(purchase_id) = result.purchase_id {
                db.with_conn(|conn| crate::db::inventory::mark_purchase_received_free(conn, purchase_id))?;
            }
        }
        Ok::<_, CommandError>(result)
    })
    .await
}
