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
    write_atomic(&paths_file(config_dir), json.as_bytes())
}

/// Zapis przez plik tymczasowy i rename. Przerwany zapis zostawia poprzedni plik.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), DbError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    {
        use std::io::Write;
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    std::fs::rename(&tmp, path)?;
    Ok(())
}

pub fn resolve(config_dir: &Path, data_dir: &Path) -> StoredPaths {
    load(config_dir).unwrap_or_else(|| defaults(data_dir, config_dir))
}

fn reset_delete_file(config_dir: &Path) -> PathBuf {
    config_dir.join("reset-delete.txt")
}

pub fn db_sidecars(path: &Path) -> Vec<PathBuf> {
    let raw = path.display().to_string();
    vec![
        path.to_path_buf(),
        PathBuf::from(format!("{raw}-wal")),
        PathBuf::from(format!("{raw}-shm")),
        PathBuf::from(format!("{raw}.before-restore")),
        PathBuf::from(format!("{raw}.restore-tmp")),
    ]
}

/// Lista plików do skasowania przy następnym starcie, zanim baza się otworzy.
pub fn schedule_reset_deletes(config_dir: &Path, files: &[PathBuf]) -> Result<(), DbError> {
    std::fs::create_dir_all(config_dir)?;
    let mut lines: Vec<String> = files
        .iter()
        .map(|path| path.display().to_string())
        .filter(|line| !line.is_empty())
        .collect();
    lines.sort();
    lines.dedup();
    std::fs::write(reset_delete_file(config_dir), lines.join("\n"))?;
    Ok(())
}

pub fn consume_reset_deletes(config_dir: &Path) -> Result<(), DbError> {
    let marker = reset_delete_file(config_dir);
    let Ok(raw) = std::fs::read_to_string(&marker) else {
        return Ok(());
    };
    let mut left = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let path = Path::new(trimmed);
        if path.is_dir() {
            continue;
        }
        if path.is_file() && std::fs::remove_file(path).is_err() {
            left.push(trimmed.to_string());
        }
    }
    if left.is_empty() {
        let _ = std::fs::remove_file(&marker);
    } else {
        std::fs::write(&marker, left.join("\n"))?;
    }
    Ok(())
}
