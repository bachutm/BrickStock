use crate::db::{
    backup::{ApplyPathsResult, BackupInfo, DataPaths},
    Database, DbError,
};
use std::path::Path;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum BackupServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn data_paths(db: &Database) -> DataPaths {
    db.data_paths()
}

pub fn export_database(
    db: &Database,
    path: String,
    password: String,
    extras: Option<&crate::db::backup::ProfileZipExtras>,
) -> Result<BackupInfo, BackupServiceError> {
    Ok(db.export_zip(path, &password, extras)?)
}

pub fn create_local_backup(db: &Database) -> Result<BackupInfo, BackupServiceError> {
    Ok(db.create_local_backup()?)
}

pub fn create_auto_backup(db: &Database) -> Result<BackupInfo, BackupServiceError> {
    Ok(db.create_auto_backup()?)
}

pub fn list_local_backups(db: &Database) -> Result<Vec<BackupInfo>, BackupServiceError> {
    Ok(db.list_local_backups()?)
}

pub fn delete_local_backup(db: &Database, path: String) -> Result<(), BackupServiceError> {
    Ok(db.delete_local_backup(path)?)
}

pub fn restore_database(
    db: &Database,
    path: String,
    password: String,
    profile: Option<(&Path, &str)>,
) -> Result<Option<String>, BackupServiceError> {
    Ok(db.restore_archive(path, &password, profile)?)
}

pub fn set_backups_dir(db: &Database, path: Option<String>) -> Result<String, BackupServiceError> {
    let dir = db.set_backups_dir_setting(path.as_deref())?;
    Ok(dir.display().to_string())
}

pub fn apply_data_paths(
    db: &Database,
    config_dir: &Path,
    db_path: String,
    secrets_dir: String,
    backups_dir: String,
) -> Result<ApplyPathsResult, BackupServiceError> {
    Ok(db.apply_data_paths(config_dir, &db_path, &secrets_dir, &backups_dir)?)
}

pub fn apply_data_root(
    db: &Database,
    config_dir: &Path,
    root: String,
) -> Result<ApplyPathsResult, BackupServiceError> {
    Ok(db.apply_data_root(config_dir, &root)?)
}
