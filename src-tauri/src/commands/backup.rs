use crate::commands::CommandError;
use crate::db::{
    backup::{ApplyPathsResult, BackupInfo, DataPaths},
    Database,
};
use crate::services::backup;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub fn data_paths(db: State<'_, Database>) -> Result<DataPaths, CommandError> {
    Ok(backup::data_paths(&db))
}

#[tauri::command]
pub fn export_database(
    db: State<'_, Database>,
    path: String,
) -> Result<BackupInfo, CommandError> {
    Ok(backup::export_database(&db, path)?)
}

#[tauri::command]
pub fn create_local_backup(db: State<'_, Database>) -> Result<BackupInfo, CommandError> {
    Ok(backup::create_local_backup(&db)?)
}

#[tauri::command]
pub fn create_auto_backup(db: State<'_, Database>) -> Result<BackupInfo, CommandError> {
    Ok(backup::create_auto_backup(&db)?)
}

#[tauri::command]
pub fn list_local_backups(db: State<'_, Database>) -> Result<Vec<BackupInfo>, CommandError> {
    Ok(backup::list_local_backups(&db)?)
}

#[tauri::command]
pub fn delete_local_backup(db: State<'_, Database>, path: String) -> Result<(), CommandError> {
    Ok(backup::delete_local_backup(&db, path)?)
}

#[tauri::command]
pub fn restore_database(db: State<'_, Database>, path: String) -> Result<(), CommandError> {
    Ok(backup::restore_database(&db, path)?)
}

#[tauri::command]
pub fn set_backups_dir(
    db: State<'_, Database>,
    path: Option<String>,
) -> Result<String, CommandError> {
    Ok(backup::set_backups_dir(&db, path)?)
}

#[tauri::command]
pub fn set_catalog_images_dir(
    db: State<'_, Database>,
    path: Option<String>,
) -> Result<String, CommandError> {
    Ok(db
        .set_catalog_images_dir(path.as_deref())
        .map(|dir| dir.display().to_string())?)
}

#[tauri::command]
pub fn get_backup_keep(db: State<'_, Database>) -> Result<i64, CommandError> {
    Ok(db.with_conn(crate::db::settings::get_backup_keep)?)
}

#[tauri::command]
pub fn set_backup_keep(db: State<'_, Database>, keep: i64) -> Result<i64, CommandError> {
    Ok(db.with_conn(|conn| crate::db::settings::set_backup_keep(conn, keep))?)
}

#[tauri::command]
pub fn apply_data_paths(
    app: AppHandle,
    db: State<'_, Database>,
    db_path: String,
    secrets_dir: String,
    backups_dir: String,
) -> Result<ApplyPathsResult, CommandError> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|err| CommandError {
            message: err.to_string(),
        })?;
    Ok(backup::apply_data_paths(
        &db,
        &config_dir,
        db_path,
        secrets_dir,
        backups_dir,
    )?)
}
