use super::{configure, migrate, Database, DbError};
use rusqlite::{backup::Backup, Connection};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_unix: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataPaths {
    pub db_path: String,
    pub backups_dir: String,
    pub secrets_dir: String,
    pub catalog_images_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyPathsResult {
    pub needs_relaunch: bool,
    pub db_path: String,
    pub secrets_dir: String,
    pub backups_dir: String,
}

fn same_path(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(left), Ok(right)) => left == right,
        _ => a == b,
    }
}

impl Database {
    pub fn resolved_backups_dir(&self) -> Result<PathBuf, DbError> {
        let custom = self.with_conn(crate::db::accounting::get_backups_dir)?;
        let dir = match custom {
            Some(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
            _ => self.backups_dir.clone(),
        };
        std::fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn set_backups_dir_setting(&self, path: Option<&str>) -> Result<PathBuf, DbError> {
        if let Some(path) = path {
            let dir = PathBuf::from(path.trim());
            std::fs::create_dir_all(&dir)?;
        }
        self.with_conn(|conn| crate::db::accounting::set_backups_dir(conn, path))?;
        self.resolved_backups_dir()
    }

    pub fn data_paths(&self) -> DataPaths {
        let backups_dir = self
            .resolved_backups_dir()
            .unwrap_or_else(|_| self.backups_dir.clone());
        DataPaths {
            db_path: self.path.display().to_string(),
            backups_dir: backups_dir.display().to_string(),
            secrets_dir: self.secrets_dir.display().to_string(),
            catalog_images_dir: self.resolved_catalog_images_dir().display().to_string(),
        }
    }

    pub fn apply_data_paths(
        &self,
        config_dir: &Path,
        db_path: &str,
        secrets_dir: &str,
        backups_dir: &str,
    ) -> Result<ApplyPathsResult, DbError> {
        let dest_db = PathBuf::from(db_path.trim());
        let dest_secrets = PathBuf::from(secrets_dir.trim());
        let dest_backups = PathBuf::from(backups_dir.trim());
        if dest_db.as_os_str().is_empty()
            || dest_secrets.as_os_str().is_empty()
            || dest_backups.as_os_str().is_empty()
        {
            return Err(DbError::Business("Wybierz trzy ścieżki zapisu".into()));
        }
        if let Some(parent) = dest_db.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::create_dir_all(&dest_secrets)?;
        std::fs::create_dir_all(&dest_backups)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&dest_secrets, std::fs::Permissions::from_mode(0o700));
        }

        self.with_conn(|conn| {
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(())
        })?;

        let db_changed = !same_path(&self.path, &dest_db);
        if db_changed {
            std::fs::copy(&self.path, &dest_db)?;
            for suffix in ["-wal", "-shm"] {
                let src = PathBuf::from(format!("{}{suffix}", self.path.display()));
                if src.exists() {
                    let dest = PathBuf::from(format!("{}{suffix}", dest_db.display()));
                    let _ = std::fs::copy(&src, dest);
                }
            }
            if let Some(dest_parent) = dest_db.parent() {
                let src_images = self.resolved_catalog_images_dir();
                copy_dir(&src_images, &dest_parent.join("catalog-images"))?;
                if let Some(src_parent) = self.path.parent() {
                    copy_dir(
                        &src_parent.join("accounting-docs"),
                        &dest_parent.join("accounting-docs"),
                    )?;
                }
            }
        }

        let secrets_changed = !same_path(&self.secrets_dir, &dest_secrets);
        if secrets_changed && self.secrets_dir.is_dir() {
            for entry in std::fs::read_dir(&self.secrets_dir)? {
                let entry = entry?;
                if !entry.file_type()?.is_file() {
                    continue;
                }
                let to = dest_secrets.join(entry.file_name());
                std::fs::copy(entry.path(), &to)?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o600));
                }
            }
        }

        self.set_backups_dir_setting(Some(dest_backups.to_str().unwrap_or(backups_dir)))?;
        crate::db::layout::save(
            config_dir,
            &crate::db::layout::StoredPaths {
                db_path: dest_db.display().to_string(),
                secrets_dir: dest_secrets.display().to_string(),
                backups_dir: dest_backups.display().to_string(),
            },
        )?;

        Ok(ApplyPathsResult {
            needs_relaunch: db_changed || secrets_changed,
            db_path: dest_db.display().to_string(),
            secrets_dir: dest_secrets.display().to_string(),
            backups_dir: dest_backups.display().to_string(),
        })
    }

    /// Ścieżki wracają na domyślne. Plik bazy, sidecary i account.key kasuje następny start.
    pub fn reset_locations_to_defaults(
        &self,
        config_dir: &Path,
        data_dir: &Path,
    ) -> Result<(), DbError> {
        self.with_conn(|conn| {
            crate::db::settings::delete_setting(conn, crate::db::accounting::BACKUPS_DIR_KEY)?;
            crate::db::settings::delete_setting(conn, crate::db::settings::CATALOG_IMAGES_DIR_KEY)?;
            crate::db::settings::set_backup_keep(conn, crate::db::settings::BACKUP_KEEP_DEFAULT)?;
            Ok(())
        })?;
        self.with_conn(|conn| {
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(())
        })?;
        let defaults = crate::db::layout::defaults(data_dir, config_dir);
        let dest_db = PathBuf::from(&defaults.db_path);
        let mut files = crate::db::layout::db_sidecars(&self.path);
        files.extend(crate::db::layout::db_sidecars(&dest_db));
        files.push(self.secrets_dir.join("account.key"));
        files.push(PathBuf::from(&defaults.secrets_dir).join("account.key"));
        if let Some(parent) = self.path.parent() {
            files.push(parent.join("account.key"));
        }
        crate::db::layout::schedule_reset_deletes(config_dir, &files)?;
        std::fs::create_dir_all(&defaults.secrets_dir)?;
        std::fs::create_dir_all(&defaults.backups_dir)?;
        crate::db::layout::save(config_dir, &defaults)?;
        Ok(())
    }

    pub fn export_to(&self, dest: impl AsRef<Path>) -> Result<BackupInfo, DbError> {
        let dest = dest.as_ref();
        require_sqlite_path(dest)?;
        refuse_live_db(&self.path, dest)?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if dest.exists() {
            std::fs::remove_file(dest)?;
        }

        {
            let conn = self.conn.lock().expect("mutex bazy zatruty");
            let mut dst = Connection::open(dest)?;
            let backup = Backup::new(&conn, &mut dst)
                .map_err(|err| DbError::Business(format!("backup: {err}")))?;
            backup
                .run_to_completion(100, std::time::Duration::from_millis(10), None)
                .map_err(|err| DbError::Business(format!("backup: {err}")))?;
        }

        strip_account_secrets(dest)?;
        validate_backup_file(dest)?;
        copy_dir(&self.accounting_docs_dir(), &docs_sidecar(dest))?;
        backup_info(dest)
    }

    pub fn create_local_backup(&self) -> Result<BackupInfo, DbError> {
        let dir = self.resolved_backups_dir()?;
        let name = format!("warehouse-{}.sqlite", timestamp_slug());
        let dest = dir.join(name);
        self.export_to(dest)
    }

    pub fn create_auto_backup(&self) -> Result<BackupInfo, DbError> {
        let dir = self.resolved_backups_dir()?;
        let name = format!("auto-warehouse-{}.sqlite", timestamp_slug());
        let dest = dir.join(name);
        let info = self.export_to(dest)?;
        let keep = self.with_conn(crate::db::settings::get_backup_keep)?;
        if keep > 0 {
            self.prune_local_backups(keep as usize)?;
        }
        Ok(info)
    }

    /// Kopia przy starcie + checkpoint WAL + trzymanie max N automatycznych kopii.
    pub fn create_startup_backup(&self) -> Result<BackupInfo, DbError> {
        {
            let conn = self.conn.lock().expect("mutex bazy zatruty");
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);");
        }
        self.create_auto_backup()
    }

    pub fn prune_local_backups(&self, keep: usize) -> Result<(), DbError> {
        let keep = keep.max(1);
        let mut items: Vec<_> = self
            .list_local_backups()?
            .into_iter()
            .filter(|item| item.file_name.starts_with("auto-warehouse-"))
            .collect();
        if items.len() <= keep {
            return Ok(());
        }
        items.sort_by(|a, b| b.modified_unix.cmp(&a.modified_unix));
        for item in items.into_iter().skip(keep) {
            let _ = std::fs::remove_file(&item.path);
        }
        Ok(())
    }

    pub fn list_local_backups(&self) -> Result<Vec<BackupInfo>, DbError> {
        let dir = self.resolved_backups_dir()?;
        let mut items = Vec::new();
        for entry in std::fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str()) != Some("sqlite") {
                continue;
            }
            items.push(backup_info(&path)?);
        }
        items.sort_by(|a, b| b.modified_unix.cmp(&a.modified_unix));
        Ok(items)
    }

    pub fn delete_local_backup(&self, path: impl AsRef<Path>) -> Result<(), DbError> {
        let path = path.as_ref();
        let canonical = path
            .canonicalize()
            .map_err(|_| DbError::Business("Nie znaleziono pliku kopii".into()))?;
        let backups_dir = self
            .resolved_backups_dir()?
            .canonicalize()
            .map_err(|_| DbError::Business("Brak katalogu lokalnych kopii".into()))?;
        if !canonical.starts_with(&backups_dir) {
            return Err(DbError::Business(
                "Można usuwać tylko lokalne kopie z katalogu aplikacji".into(),
            ));
        }
        if canonical.extension().and_then(|ext| ext.to_str()) != Some("sqlite") {
            return Err(DbError::Business("To nie jest plik kopii SQLite".into()));
        }
        std::fs::remove_file(&canonical)?;
        let docs = docs_sidecar(&canonical);
        if docs.is_dir() {
            std::fs::remove_dir_all(&docs)?;
        }
        Ok(())
    }

    pub fn delete_all_local_backups(&self) -> Result<usize, DbError> {
        let dir = self.resolved_backups_dir()?;
        let backups = self.list_local_backups()?;
        let mut removed = 0usize;
        for backup in backups {
            self.delete_local_backup(&backup.path)?;
            removed += 1;
        }
        for entry in std::fs::read_dir(&dir)? {
            let path = entry?.path();
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.ends_with(".sqlite-journal")
                || name.ends_with(".sqlite-wal")
                || name.ends_with(".sqlite-shm")
            {
                if std::fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    pub fn restore_from(&self, source: impl AsRef<Path>) -> Result<(), DbError> {
        let source = source.as_ref();
        require_sqlite_path(source)?;
        validate_backup_file(source)?;

        let staging = self.path.with_extension("sqlite.restore-tmp");
        if staging.exists() {
            std::fs::remove_file(&staging)?;
        }
        std::fs::copy(source, &staging)?;
        let previous = self.path.with_extension("sqlite.before-restore");

        {
            let mut guard = self.conn.lock().expect("mutex bazy zatruty");
            guard
                .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
                .map_err(DbError::from)?;

            let old = std::mem::replace(&mut *guard, Connection::open_in_memory()?);
            drop(old);

            remove_sidecar(&self.path);
            if self.path.exists() {
                if previous.exists() {
                    std::fs::remove_file(&previous)?;
                }
                std::fs::rename(&self.path, &previous)?;
            }
            std::fs::rename(&staging, &self.path)?;

            match reopen_live(&self.path) {
                Ok(conn) => {
                    *guard = conn;
                    restore_docs_sidecar(source, &self.accounting_docs_dir())?;
                    Ok(())
                }
                Err(err) => {
                    if previous.exists() {
                        let _ = std::fs::remove_file(&self.path);
                        let _ = std::fs::rename(&previous, &self.path);
                    }
                    match reopen_live(&self.path) {
                        Ok(conn) => *guard = conn,
                        Err(_) => {
                            if let Ok(conn) = Connection::open(&self.path) {
                                let _ = configure(&conn);
                                *guard = conn;
                            }
                        }
                    }
                    Err(err)
                }
            }
        }
    }
}

fn validate_backup_file(path: &Path) -> Result<(), DbError> {
    if !path.is_file() {
        return Err(DbError::Business("Plik kopii nie istnieje".into()));
    }
    let conn = Connection::open(path)?;
    configure(&conn)?;
    let ok: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations'",
        [],
        |row| row.get(0),
    )?;
    if ok == 0 {
        return Err(DbError::Business(
            "Plik nie wygląda na bazę BrickStock".into(),
        ));
    }
    let version: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;
    if version < 1 {
        return Err(DbError::Business(
            "Kopia nie ma zastosowanych migracji".into(),
        ));
    }
    Ok(())
}

fn require_sqlite_path(path: &Path) -> Result<(), DbError> {
    if path.extension().and_then(|ext| ext.to_str()) != Some("sqlite") {
        return Err(DbError::Business(
            "Plik kopii musi mieć rozszerzenie .sqlite".into(),
        ));
    }
    Ok(())
}

fn refuse_live_db(live: &Path, dest: &Path) -> Result<(), DbError> {
    let Ok(live) = live.canonicalize() else {
        return Ok(());
    };
    if dest
        .canonicalize()
        .ok()
        .is_some_and(|dest| dest == live)
    {
        return Err(DbError::Business(
            "Nie nadpisuj działającej bazy eksportem".into(),
        ));
    }
    Ok(())
}

fn docs_sidecar(sqlite: &Path) -> PathBuf {
    let stem = sqlite
        .file_stem()
        .and_then(|name| name.to_str())
        .unwrap_or("warehouse");
    sqlite.with_file_name(format!("{stem}-docs"))
}

fn copy_dir(src: &Path, dst: &Path) -> Result<(), DbError> {
    if !src.is_dir() {
        return Ok(());
    }
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let to = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &to)?;
        } else {
            std::fs::copy(entry.path(), to)?;
        }
    }
    Ok(())
}

fn restore_docs_sidecar(source_sqlite: &Path, live_docs: &Path) -> Result<(), DbError> {
    let sidecar = docs_sidecar(source_sqlite);
    if !sidecar.is_dir() {
        return Ok(());
    }
    if live_docs.exists() {
        std::fs::remove_dir_all(live_docs)?;
    }
    copy_dir(&sidecar, live_docs)
}

fn strip_account_secrets(path: &Path) -> Result<(), DbError> {
    let conn = Connection::open(path)?;
    conn.execute(
        "DELETE FROM app_settings WHERE key LIKE 'account.%'",
        [],
    )?;
    Ok(())
}

fn reopen_live(path: &Path) -> Result<Connection, DbError> {
    let conn = Connection::open(path)?;
    configure(&conn)?;
    migrate(&conn)?;
    Ok(conn)
}

fn backup_info(path: &Path) -> Result<BackupInfo, DbError> {
    let meta = std::fs::metadata(path)?;
    let modified_unix = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    Ok(BackupInfo {
        path: path.display().to_string(),
        file_name: path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("warehouse.sqlite")
            .to_string(),
        size_bytes: meta.len(),
        modified_unix,
    })
}

fn remove_sidecar(db_path: &Path) {
    let wal = append_suffix(db_path, "-wal");
    let shm = append_suffix(db_path, "-shm");
    let _ = std::fs::remove_file(wal);
    let _ = std::fs::remove_file(shm);
}

fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut file_name = path
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_else(|| "warehouse.sqlite".into());
    file_name.push(suffix);
    path.with_file_name(file_name)
}

fn timestamp_slug() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    format!("{secs}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::products::insert_product;
    use crate::validation::{validate_product_input, ProductInput};
    use tempfile::tempdir;

    #[test]
    fn export_and_restore_preserves_data() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("warehouse.sqlite");
        let db = Database::open(&db_path).unwrap();
        db.with_conn(|conn| {
            insert_product(
                conn,
                &validate_product_input(&ProductInput {
                    sku: "75301".into(),
                    name: "X-Wing".into(),
                    product_type: "SET".into(),
                    series: None,
                    release_year: None,
                    piece_count: None,
                    image_path: None,
                    description: None,
                    notes: None,
                    wanted: false,
                    wanted_price_grosze: None,
                    wanted_qty: None,
                })
                .unwrap(),
            )?;
            Ok(())
        })
        .unwrap();

        let docs = db.accounting_docs_dir();
        std::fs::create_dir_all(&docs).unwrap();
        std::fs::write(docs.join("fv.pdf"), b"pdf-bytes").unwrap();

        let backup = db.create_local_backup().unwrap();
        assert!(PathBuf::from(&backup.path).is_file());

        db.with_conn(|conn| {
            conn.execute("DELETE FROM products", [])?;
            Ok(())
        })
        .unwrap();
        std::fs::remove_dir_all(&docs).unwrap();
        assert!(!docs.join("fv.pdf").is_file());
        assert_eq!(
            db.with_conn(|conn| {
                let count: i64 =
                    conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
                Ok(count)
            })
            .unwrap(),
            0
        );

        db.restore_from(&backup.path).unwrap();
        assert_eq!(
            db.with_conn(|conn| {
                let count: i64 =
                    conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
                Ok(count)
            })
            .unwrap(),
            1
        );
        assert_eq!(std::fs::read(docs.join("fv.pdf")).unwrap(), b"pdf-bytes");

        let listed = db.list_local_backups().unwrap();
        assert!(!listed.is_empty());
    }

    #[test]
    fn prune_deletes_auto_only() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("warehouse.sqlite");
        let db = Database::open(&db_path).unwrap();
        let backups = db.resolved_backups_dir().unwrap();
        let manual = backups.join("warehouse-1.sqlite");
        let auto_old = backups.join("auto-warehouse-1.sqlite");
        let auto_new = backups.join("auto-warehouse-2.sqlite");
        std::fs::write(&manual, b"manual").unwrap();
        std::fs::write(&auto_old, b"old").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(&auto_new, b"new").unwrap();
        db.prune_local_backups(1).unwrap();
        assert!(manual.is_file());
        assert!(auto_new.is_file());
        assert!(!auto_old.is_file());
    }

    #[test]
    fn reset_locations_schedules_db_and_account_key_delete() {
        let dir = tempdir().unwrap();
        let custom = dir.path().join("custom");
        std::fs::create_dir_all(&custom).unwrap();
        let db_path = custom.join("moved.sqlite");
        let db = Database::open(&db_path).unwrap();
        std::fs::write(custom.join("moved.sqlite.before-restore"), b"old").unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(data.join("leftover")).unwrap();
        std::fs::write(data.join("warehouse.sqlite"), b"stale").unwrap();
        db.reset_locations_to_defaults(&config, &data).unwrap();
        let stored = crate::db::layout::load(&config).unwrap();
        assert_eq!(
            stored.db_path,
            data.join("warehouse.sqlite").display().to_string()
        );
        drop(db);
        crate::db::layout::consume_reset_deletes(&config).unwrap();
        assert!(!db_path.exists());
        assert!(!custom.join("moved.sqlite.before-restore").exists());
        assert!(!custom.join("secrets").join("account.key").exists());
        assert!(!data.join("warehouse.sqlite").exists());
    }
}
