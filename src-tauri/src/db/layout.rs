use super::DbError;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredPaths {
    pub db_path: String,
    pub secrets_dir: String,
    pub backups_dir: String,
}

pub fn paths_file(config_dir: &Path) -> PathBuf {
    config_dir.join("paths.json")
}

pub fn defaults(data_dir: &Path, config_dir: &Path) -> StoredPaths {
    StoredPaths {
        db_path: data_dir.join("warehouse.sqlite").display().to_string(),
        secrets_dir: config_dir.join("secrets").display().to_string(),
        backups_dir: data_dir.join("backups").display().to_string(),
    }
}

pub fn load(config_dir: &Path) -> Option<StoredPaths> {
    let raw = std::fs::read_to_string(paths_file(config_dir)).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn save(config_dir: &Path, paths: &StoredPaths) -> Result<(), DbError> {
    std::fs::create_dir_all(config_dir)?;
    let json = serde_json::to_string_pretty(paths)
        .map_err(|_| DbError::Business("Nie udało się zapisać ścieżek".into()))?;
    std::fs::write(paths_file(config_dir), json)?;
    Ok(())
}

pub fn resolve(config_dir: &Path, data_dir: &Path) -> StoredPaths {
    load(config_dir).unwrap_or_else(|| defaults(data_dir, config_dir))
}
