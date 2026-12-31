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
    pub accounting_docs_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyPathsResult {
    pub needs_relaunch: bool,
    pub db_path: String,
    pub secrets_dir: String,
    pub backups_dir: String,
}

pub struct ProfileZipExtras {
    pub name: String,
    pub avatar: Option<String>,
    pub avatar_file: Option<PathBuf>,
    pub ui_settings: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileZipMeta {
    name: String,
    avatar: Option<String>,
    avatar_ext: Option<String>,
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
            _ => self.backups_dir(),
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
            .unwrap_or_else(|_| self.backups_dir());
        DataPaths {
            db_path: self.db_path().display().to_string(),
            backups_dir: backups_dir.display().to_string(),
            secrets_dir: self.secrets_dir().display().to_string(),
            catalog_images_dir: self.resolved_catalog_images_dir().display().to_string(),
            accounting_docs_dir: self.resolved_accounting_docs_dir().display().to_string(),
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

        let db_changed = !same_path(&self.db_path(), &dest_db);
        if db_changed {
            if dest_db.exists() {
                std::fs::remove_file(&dest_db)?;
            }
            // Po resecie plik mógł zniknąć z dysku, a połączenie nadal trzyma bazę.
            self.with_live_conn(|_, conn| {
                let conn = conn.lock().expect("mutex bazy zatruty");
                let mut dst = Connection::open(&dest_db)?;
                let backup = Backup::new(&conn, &mut dst)
                    .map_err(|err| DbError::Business(format!("backup: {err}")))?;
                backup
                    .run_to_completion(100, std::time::Duration::from_millis(10), None)
                    .map_err(|err| DbError::Business(format!("backup: {err}")))?;
                Ok(())
            })?;
            if let Some(dest_parent) = dest_db.parent() {
                let src_images = self.resolved_catalog_images_dir();
                copy_dir(&src_images, &dest_parent.join("catalog-images"))?;
                if let Some(src_parent) = self.db_path().parent() {
                    copy_dir(
                        &src_parent.join("accounting-docs"),
                        &dest_parent.join("accounting-docs"),
                    )?;
                }
            }
        }

        let secrets_changed = !same_path(&self.secrets_dir(), &dest_secrets);
        if secrets_changed && self.secrets_dir().is_dir() {
            for entry in std::fs::read_dir(&self.secrets_dir())? {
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
        crate::db::profiles::retarget_db(
            config_dir,
            &self.db_path(),
            &dest_db,
            &dest_secrets,
            &dest_backups,
        )?;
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

    pub fn apply_data_root(
        &self,
        config_dir: &Path,
        root: &str,
    ) -> Result<ApplyPathsResult, DbError> {
        let root = PathBuf::from(root.trim());
        if root.as_os_str().is_empty() {
            return Err(DbError::Business("Wybierz folder na dane".into()));
        }
        std::fs::create_dir_all(&root)?;
        let dest_db = root.join("baza").join("warehouse.sqlite");
        let dest_secrets = root.join("klucz");
        let dest_backups = root.join("kopie");
        let dest_images = root.join("grafiki");
        let dest_docs = root.join("dokumenty");
        let src_images = self.resolved_catalog_images_dir();
        let src_docs = self.resolved_accounting_docs_dir();
        let src_backups = self.resolved_backups_dir()?;
        let result = self.apply_data_paths(
            config_dir,
            dest_db.to_str().unwrap_or(""),
            dest_secrets.to_str().unwrap_or(""),
            dest_backups.to_str().unwrap_or(""),
        )?;
        if src_images != dest_images {
            copy_dir(&src_images, &dest_images)?;
        }
        if src_docs != dest_docs {
            copy_dir(&src_docs, &dest_docs)?;
        }
        if src_backups != dest_backups {
            copy_dir(&src_backups, &dest_backups)?;
        }
        std::fs::create_dir_all(&dest_images)?;
        std::fs::create_dir_all(&dest_docs)?;
        if result.needs_relaunch {
            let opened = Database::open_with_layout(&result.db_path, &result.secrets_dir, &result.backups_dir)?;
            opened.set_catalog_images_dir(dest_images.to_str())?;
            opened.set_accounting_docs_dir(dest_docs.to_str())?;
        } else {
            self.set_catalog_images_dir(dest_images.to_str())?;
            self.set_accounting_docs_dir(dest_docs.to_str())?;
        }
        Ok(result)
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
        let mut files = crate::db::layout::db_sidecars(&self.db_path());
        files.push(self.secrets_dir().join("account.key"));
        if let Some(parent) = self.db_path().parent() {
            files.push(parent.join("account.key"));
        }
        // Bez profiles.json zostaje stare zachowanie: reset wraca na warehouse.sqlite.
        // Z profilami kasujemy tylko pliki otwartego profilu, nie cudzą bazę.
        if !crate::db::profiles::index_exists(config_dir) {
            files.extend(crate::db::layout::db_sidecars(&dest_db));
            files.push(PathBuf::from(&defaults.secrets_dir).join("account.key"));
            std::fs::create_dir_all(&defaults.secrets_dir)?;
            std::fs::create_dir_all(&defaults.backups_dir)?;
        }
        crate::db::layout::save(config_dir, &defaults)?;
        crate::db::layout::schedule_reset_deletes(config_dir, &files)?;
        Ok(())
    }

    pub fn export_to(&self, dest: impl AsRef<Path>) -> Result<BackupInfo, DbError> {
        let dest = dest.as_ref();
        require_sqlite_path(dest)?;
        refuse_live_db(&self.db_path(), dest)?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if dest.exists() {
            std::fs::remove_file(dest)?;
        }

        {
            self.with_live_conn(|_, conn| {
                let conn = conn.lock().expect("mutex bazy zatruty");
                let mut dst = Connection::open(dest)?;
                let backup = Backup::new(&conn, &mut dst)
                    .map_err(|err| DbError::Business(format!("backup: {err}")))?;
                backup
                    .run_to_completion(100, std::time::Duration::from_millis(10), None)
                    .map_err(|err| DbError::Business(format!("backup: {err}")))?;
                Ok(())
            })?;
        }

        strip_account_secrets(dest)?;
        stamp_backup(dest)?;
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

    pub fn export_zip(
        &self,
        dest: impl AsRef<Path>,
        password: &str,
        extras: Option<&ProfileZipExtras>,
    ) -> Result<BackupInfo, DbError> {
        let dest = dest.as_ref();
        if dest.extension().and_then(|ext| ext.to_str()) != Some("zip") {
            return Err(DbError::Business("Kopia ręczna musi być plikiem .zip".into()));
        }
        if password.trim().len() < 8 {
            return Err(DbError::Business(
                "Hasło profilu musi mieć co najmniej 8 znaków".into(),
            ));
        }
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let staging_dir = std::env::temp_dir().join(format!("brickstock-zip-{}", timestamp_slug()));
        std::fs::create_dir_all(&staging_dir)?;
        let staging = staging_dir.join("warehouse.sqlite");
        let exported = self.export_to(&staging);
        let result =
            exported.and_then(|_| write_profile_zip(self, dest, &staging, password.trim(), extras));
        let _ = std::fs::remove_dir_all(&staging_dir);
        result?;
        backup_info(dest)
    }

    pub fn restore_archive(
        &self,
        source: impl AsRef<Path>,
        password: &str,
        profile: Option<(&Path, &str)>,
    ) -> Result<Option<String>, DbError> {
        let source = source.as_ref();
        if source.extension().and_then(|ext| ext.to_str()) != Some("zip") {
            self.restore_from(source)?;
            return Ok(None);
        }
        let temp = std::env::temp_dir().join(format!("brickstock-restore-{}", timestamp_slug()));
        std::fs::create_dir_all(&temp)?;
        let extracted = extract_profile_zip(source, &temp, password);
        let result = extracted.and_then(|()| self.apply_extracted_profile(&temp, password, profile));
        let _ = std::fs::remove_dir_all(&temp);
        result
    }

    fn apply_extracted_profile(
        &self,
        temp: &Path,
        password: &str,
        profile: Option<(&Path, &str)>,
    ) -> Result<Option<String>, DbError> {
        let sqlite = temp.join("warehouse.sqlite");
        let key = temp.join("secrets").join("account.key");
        if !key.is_file() {
            return Err(DbError::Business("W kopii brak klucza szyfrowania".into()));
        }
        let dest_key = self.secrets_dir().join("account.key");
        std::fs::create_dir_all(self.secrets_dir())?;
        std::fs::copy(&key, &dest_key)?;
        crate::db::secret::init_from_dir(&self.secrets_dir(), None)?;
        let docs = temp.join("accounting-docs");
        if docs.is_dir() {
            copy_dir(&docs, &docs_sidecar(&sqlite))?;
        }
        self.restore_from(&sqlite)?;
        let images = temp.join("catalog-images");
        if images.is_dir() {
            let live = self.resolved_catalog_images_dir();
            if live.exists() {
                std::fs::remove_dir_all(&live)?;
            }
            copy_dir(&images, &live)?;
        }
        let backups = temp.join("backups");
        if backups.is_dir() {
            copy_dir(&backups, &self.resolved_backups_dir()?)?;
        }
        if let Some((config_dir, id)) = profile {
            apply_profile_zip(config_dir, id, temp, password)?;
        }
        let ui = temp.join("ui-settings.json");
        if ui.is_file() {
            return Ok(Some(std::fs::read_to_string(ui)?));
        }
        Ok(None)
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
        self.sweep_orphan_backup_docs()?;
        Ok(info)
    }

    /// Kopia przy starcie + checkpoint WAL + trzymanie max N automatycznych kopii.
    pub fn create_startup_backup(&self) -> Result<BackupInfo, DbError> {
        {
            let _ = self.with_conn(|conn| {
                conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);")?;
                Ok(())
            });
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
            let path = PathBuf::from(&item.path);
            let _ = std::fs::remove_file(&path);
            let docs = docs_sidecar(&path);
            if docs.is_dir() {
                let _ = std::fs::remove_dir_all(&docs);
            }
        }
        self.sweep_orphan_backup_docs()?;
        Ok(())
    }

    fn sweep_orphan_backup_docs(&self) -> Result<(), DbError> {
        let dir = self.resolved_backups_dir()?;
        for entry in std::fs::read_dir(&dir)? {
            let path = entry?.path();
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if !path.is_dir() || !name.ends_with("-docs") {
                continue;
            }
            let sqlite = dir.join(format!("{}.sqlite", name.trim_end_matches("-docs")));
            if !sqlite.is_file() {
                let _ = std::fs::remove_dir_all(&path);
            }
        }
        Ok(())
    }

    pub fn list_local_backups(&self) -> Result<Vec<BackupInfo>, DbError> {
        let dir = self.resolved_backups_dir()?;
        let mut items = Vec::new();
        for entry in std::fs::read_dir(&dir)? {
            let entry = entry?;
            let path = entry.path();
            let ext = path.extension().and_then(|ext| ext.to_str());
            if ext != Some("sqlite") && ext != Some("zip") {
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
        let ext = canonical.extension().and_then(|ext| ext.to_str());
        if ext != Some("sqlite") && ext != Some("zip") {
            return Err(DbError::Business("To nie jest plik kopii".into()));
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
            } else if path.is_dir() && (name.starts_with("before-profiles-") || name.ends_with("-docs"))
            {
                if std::fs::remove_dir_all(&path).is_ok() {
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
        verify_backup_seal(source)?;

        let staging = self.db_path().with_extension("sqlite.restore-tmp");
        if staging.exists() {
            std::fs::remove_file(&staging)?;
        }
        std::fs::copy(source, &staging)?;
        let previous = self.db_path().with_extension("sqlite.before-restore");
        // with_live_conn trzyma mutex bazy. Katalog dokumentów trzeba wziąć wcześniej,
        // bo accounting_docs_dir ponownie blokuje ten sam mutex.
        let docs_dir = self.accounting_docs_dir();

        self.with_live_conn(|path, conn_mutex| {
            let mut guard = conn_mutex.lock().expect("mutex bazy zatruty");
            guard
                .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
                .map_err(DbError::from)?;

            let old = std::mem::replace(&mut *guard, Connection::open_in_memory()?);
            drop(old);

            remove_sidecar(path);
            if path.exists() {
                if previous.exists() {
                    std::fs::remove_file(&previous)?;
                }
                std::fs::rename(path, &previous)?;
            }
            std::fs::rename(&staging, path)?;

            match reopen_live(path) {
                Ok(conn) => {
                    *guard = conn;
                    restore_docs_sidecar(source, &docs_dir)?;
                    Ok(())
                }
                Err(err) => {
                    if previous.exists() {
                        let _ = std::fs::remove_file(path);
                        let _ = std::fs::rename(&previous, path);
                    }
                    match reopen_live(path) {
                        Ok(conn) => *guard = conn,
                        Err(_) => {
                            if let Ok(conn) = Connection::open(path) {
                                let _ = configure(&conn);
                                *guard = conn;
                            }
                        }
                    }
                    Err(err)
                }
            }
        })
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

const BACKUP_SEAL_KEY: &str = "profile.backup_seal";
const BACKUP_SEAL_PLAIN: &str = "brickstock-profile";

fn stamp_backup(path: &Path) -> Result<(), DbError> {
    let conn = Connection::open(path)?;
    let sealed = crate::db::secret::seal(BACKUP_SEAL_PLAIN)?;
    crate::db::settings::set_setting(&conn, BACKUP_SEAL_KEY, &sealed)?;
    Ok(())
}

fn verify_backup_seal(path: &Path) -> Result<(), DbError> {
    let conn = Connection::open(path)?;
    let Some(raw) = crate::db::settings::get_setting(&conn, BACKUP_SEAL_KEY)? else {
        return Err(DbError::Business(
            "Kopia nie ma znaku profilu. Zrób nową kopię w tym profilu.".into(),
        ));
    };
    match crate::db::secret::open_blob(&raw) {
        Ok(plain) if plain == BACKUP_SEAL_PLAIN => Ok(()),
        _ => Err(DbError::Business(
            "Kopia należy do innego profilu. Klucz nie pasuje.".into(),
        )),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppFile {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
}

fn push_file(out: &mut Vec<AppFile>, path: &Path) {
    if !path.is_file() {
        return;
    }
    let size = std::fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
    out.push(AppFile {
        path: path.display().to_string(),
        name: path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("plik")
            .to_string(),
        size_bytes: size,
    });
}

fn push_tree(out: &mut Vec<AppFile>, dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            push_tree(out, &path);
        } else {
            push_file(out, &path);
        }
    }
}

pub fn list_app_files(
    db: &Database,
    config_dir: &Path,
    data_dir: &Path,
) -> Result<Vec<AppFile>, DbError> {
    let mut files = Vec::new();
    for sidecar in crate::db::layout::db_sidecars(&db.db_path()) {
        push_file(&mut files, &sidecar);
    }
    push_tree(&mut files, &db.secrets_dir());
    push_tree(&mut files, &db.resolved_backups_dir()?);
    push_tree(&mut files, &db.resolved_catalog_images_dir());
    push_tree(&mut files, &db.resolved_accounting_docs_dir());
    push_tree(&mut files, &config_dir.join("profile-avatars"));
    for name in [
        "profiles.json",
        "profiles.json.bak",
        "paths.json",
        "brickair.json",
        "reset-delete.txt",
    ] {
        push_file(&mut files, &config_dir.join(name));
    }
    push_tree(&mut files, &data_dir.join("backups"));
    push_tree(&mut files, &data_dir.join("catalog-images"));
    push_tree(&mut files, &data_dir.join("profiles"));
    push_tree(&mut files, &config_dir.join("profiles"));
    push_file(&mut files, &data_dir.join("warehouse.sqlite"));
    push_file(&mut files, &config_dir.join("secrets").join("account.key"));
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files.dedup_by(|a, b| a.path == b.path);
    Ok(files)
}

pub fn delete_app_file(
    db: &Database,
    config_dir: &Path,
    data_dir: &Path,
    path: &Path,
) -> Result<(), DbError> {
    let allowed = list_app_files(db, config_dir, data_dir)?;
    let wanted = path.display().to_string();
    if !allowed.iter().any(|file| file.path == wanted) {
        return Err(DbError::Business(
            "Można usuwać tylko pliki utworzone przez BrickStock.".into(),
        ));
    }
    if path.is_file() {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

pub fn delete_all_app_files(
    db: &Database,
    config_dir: &Path,
    data_dir: &Path,
) -> Result<(), DbError> {
    let files = list_app_files(db, config_dir, data_dir)?;
    for file in files {
        let path = Path::new(&file.path);
        if path.is_file() {
            std::fs::remove_file(path)?;
        }
    }
    Ok(())
}

fn write_profile_zip(
    db: &Database,
    dest: &Path,
    sqlite: &Path,
    password: &str,
    extras: Option<&ProfileZipExtras>,
) -> Result<(), DbError> {
    let file = std::fs::File::create(dest)?;
    let mut zip = zip::ZipWriter::new(file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .with_aes_encryption(zip::AesMode::Aes256, password);
    add_zip_file(&mut zip, "warehouse.sqlite", sqlite, options)?;
    let key = db.secrets_dir().join("account.key");
    if !key.is_file() {
        return Err(DbError::Business("Brak klucza kont".into()));
    }
    add_zip_file(&mut zip, "secrets/account.key", &key, options)?;
    add_zip_tree(&mut zip, "catalog-images", &db.resolved_catalog_images_dir(), options)?;
    add_zip_tree(&mut zip, "accounting-docs", &db.accounting_docs_dir(), options)?;
    let backups = db.resolved_backups_dir()?;
    if backups.is_dir() {
        for entry in std::fs::read_dir(&backups)? {
            let path = entry?.path();
            if path == dest || path.extension().and_then(|ext| ext.to_str()) == Some("zip") {
                continue;
            }
            let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("kopia");
            if path.is_file() {
                add_zip_file(&mut zip, &format!("backups/{name}"), &path, options)?;
            }
        }
    }
    if let Some(extras) = extras {
        let avatar_ext = extras.avatar_file.as_ref().and_then(|path| {
            path.extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.to_ascii_lowercase())
        });
        let meta = ProfileZipMeta {
            name: extras.name.clone(),
            avatar: extras.avatar.clone(),
            avatar_ext: avatar_ext.clone(),
        };
        let json = serde_json::to_vec(&meta)
            .map_err(|_| DbError::Business("Nie udało się zapisać profilu w kopii".into()))?;
        add_zip_bytes(&mut zip, "profile.json", &json, options)?;
        if let (Some(path), Some(ext)) = (extras.avatar_file.as_ref(), avatar_ext) {
            if path.is_file() {
                add_zip_file(&mut zip, &format!("profile-avatar.{ext}"), path, options)?;
            }
        }
        if let Some(ui) = extras.ui_settings.as_deref() {
            add_zip_bytes(&mut zip, "ui-settings.json", ui.as_bytes(), options)?;
        }
    }
    zip.finish()
        .map_err(|err| DbError::Business(format!("zip: {err}")))?;
    Ok(())
}

fn add_zip_bytes(
    zip: &mut zip::ZipWriter<std::fs::File>,
    name: &str,
    bytes: &[u8],
    options: zip::write::FileOptions<'_, '_, ()>,
) -> Result<(), DbError> {
    zip.start_file(name, options)
        .map_err(|err| DbError::Business(format!("zip: {err}")))?;
    use std::io::Write;
    zip.write_all(bytes)?;
    Ok(())
}

fn apply_profile_zip(
    config_dir: &Path,
    id: &str,
    temp: &Path,
    password: &str,
) -> Result<(), DbError> {
    let meta_path = temp.join("profile.json");
    if meta_path.is_file() {
        let meta: ProfileZipMeta = serde_json::from_slice(&std::fs::read(&meta_path)?)
            .map_err(|_| DbError::Business("Kopia ma uszkodzony profil".into()))?;
        crate::db::profiles::rename(config_dir, id, &meta.name)?;
        if let Some(ext) = meta.avatar_ext.as_deref() {
            let file = temp.join(format!("profile-avatar.{ext}"));
            if file.is_file() {
                crate::db::profiles::set_avatar_file(config_dir, id, &file)?;
            }
        } else if let Some(avatar) = meta.avatar.as_deref() {
            let _ = crate::db::profiles::set_avatar(config_dir, id, Some(avatar));
        }
    }
    let current = crate::db::profiles::get(config_dir, id)?;
    if !current.has_password {
        crate::db::profiles::replace_password(config_dir, id, password)?;
    }
    Ok(())
}

fn add_zip_file(
    zip: &mut zip::ZipWriter<std::fs::File>,
    name: &str,
    path: &Path,
    options: zip::write::FileOptions<'_, '_, ()>,
) -> Result<(), DbError> {
    zip.start_file(name, options)
        .map_err(|err| DbError::Business(format!("zip: {err}")))?;
    let mut input = std::fs::File::open(path)?;
    std::io::copy(&mut input, zip)?;
    Ok(())
}

fn add_zip_tree(
    zip: &mut zip::ZipWriter<std::fs::File>,
    prefix: &str,
    dir: &Path,
    options: zip::write::FileOptions<'_, '_, ()>,
) -> Result<(), DbError> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        let name = path.file_name().and_then(|name| name.to_str()).unwrap_or("plik");
        let entry_name = format!("{prefix}/{name}");
        if path.is_dir() {
            add_zip_tree(zip, &entry_name, &path, options)?;
        } else {
            add_zip_file(zip, &entry_name, &path, options)?;
        }
    }
    Ok(())
}

fn extract_profile_zip(source: &Path, dest: &Path, password: &str) -> Result<(), DbError> {
    let file = std::fs::File::open(source)?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|_| DbError::Business("To nie jest kopia ZIP BrickStock".into()))?;
    for index in 0..archive.len() {
        let mut entry = archive
            .by_index_decrypt(index, password.as_bytes())
            .map_err(|_| DbError::Business("Hasło profilu nie otwiera tej kopii".into()))?;
        if !entry.encrypted() {
            return Err(DbError::Business(
                "Kopia ZIP nie jest zabezpieczona hasłem".into(),
            ));
        }
        let name = entry
            .name()
            .map_err(|err| DbError::Business(format!("zip: {err}")))?
            .replace('\\', "/");
        if name.contains("..") || name.starts_with('/') {
            return Err(DbError::Business("Kopia ZIP ma niedozwoloną ścieżkę".into()));
        }
        let out = dest.join(&name);
        if entry.is_dir() {
            std::fs::create_dir_all(&out)?;
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut output = std::fs::File::create(&out)?;
        std::io::copy(&mut entry, &mut output)?;
    }
    if !dest.join("warehouse.sqlite").is_file() {
        return Err(DbError::Business("W kopii brak pliku bazy".into()));
    }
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
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let seq = SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{secs}-{}-{seq}", std::process::id())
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
        std::fs::create_dir_all(backups.join("auto-warehouse-1-docs")).unwrap();
        std::fs::write(backups.join("auto-warehouse-1-docs").join("fv.lw1"), b"doc").unwrap();
        std::fs::create_dir_all(backups.join("auto-warehouse-orphan-docs")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(30));
        std::fs::write(&auto_new, b"new").unwrap();
        db.prune_local_backups(1).unwrap();
        assert!(manual.is_file());
        assert!(auto_new.is_file());
        assert!(!auto_old.is_file());
        assert!(!backups.join("auto-warehouse-1-docs").exists());
        assert!(!backups.join("auto-warehouse-orphan-docs").exists());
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

    #[test]
    fn restore_rejects_backup_from_another_profile_key() {
        let dir = tempdir().unwrap();
        let a_path = dir.path().join("a").join("warehouse.sqlite");
        let b_path = dir.path().join("b").join("warehouse.sqlite");
        std::fs::create_dir_all(a_path.parent().unwrap()).unwrap();
        std::fs::create_dir_all(b_path.parent().unwrap()).unwrap();
        let db_a = Database::open(&a_path).unwrap();
        let backup = db_a.create_local_backup().unwrap();
        db_a.close();
        let db_b = Database::open(&b_path).unwrap();
        let err = db_b.restore_from(&backup.path).unwrap_err();
        assert!(err.to_string().contains("innego profilu"));
        let db_a = Database::open(&a_path).unwrap();
        db_a.restore_from(&backup.path).unwrap();
    }

    #[test]
    fn delete_app_file_rejects_path_outside_program_files() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("warehouse.sqlite");
        let db = Database::open(&db_path).unwrap();
        let foreign = dir.path().join("notes.txt");
        std::fs::write(&foreign, b"keep").unwrap();
        let err = delete_app_file(&db, dir.path(), dir.path(), &foreign).unwrap_err();
        assert!(err.to_string().contains("BrickStock"));
        assert!(foreign.is_file());
        delete_app_file(&db, dir.path(), dir.path(), &db_path).unwrap();
        assert!(!db_path.is_file());
    }

    #[test]
    fn delete_all_app_files_removes_listed_program_files() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("warehouse.sqlite");
        let db = Database::open(&db_path).unwrap();
        let foreign = dir.path().join("notes.txt");
        std::fs::write(&foreign, b"keep").unwrap();
        std::fs::write(dir.path().join("brickair.json"), b"{}").unwrap();
        delete_all_app_files(&db, dir.path(), dir.path()).unwrap();
        assert!(!db_path.is_file());
        assert!(!dir.path().join("brickair.json").is_file());
        assert!(foreign.is_file());
    }

    #[test]
    fn zip_backup_restores_with_profile_password() {
        let dir = tempdir().unwrap();
        let a_path = dir.path().join("a").join("warehouse.sqlite");
        let b_path = dir.path().join("b").join("warehouse.sqlite");
        std::fs::create_dir_all(a_path.parent().unwrap()).unwrap();
        std::fs::create_dir_all(b_path.parent().unwrap()).unwrap();
        let db_a = Database::open(&a_path).unwrap();
        let zip_path = dir.path().join("kopia.zip");
        db_a.export_zip(&zip_path, "profil12", None).unwrap();
        db_a.close();
        let db_b = Database::open(&b_path).unwrap();
        let err = db_b.restore_archive(&zip_path, "zle-haslo", None).unwrap_err();
        assert!(err.to_string().contains("Hasło"));
        db_b.restore_archive(&zip_path, "profil12", None).unwrap();
        assert_eq!(
            std::fs::read(dir.path().join("a").join("secrets").join("account.key")).unwrap(),
            std::fs::read(dir.path().join("b").join("secrets").join("account.key")).unwrap()
        );
    }

    #[test]
    fn zip_backup_keeps_profile_docs_and_ui_settings() {
        let dir = tempdir().unwrap();
        let a_path = dir.path().join("a").join("warehouse.sqlite");
        let b_path = dir.path().join("b").join("warehouse.sqlite");
        std::fs::create_dir_all(a_path.parent().unwrap()).unwrap();
        std::fs::create_dir_all(b_path.parent().unwrap()).unwrap();
        let db_a = Database::open(&a_path).unwrap();
        let docs = db_a.accounting_docs_dir();
        std::fs::create_dir_all(&docs).unwrap();
        std::fs::write(docs.join("rachunek.txt"), b"fv").unwrap();
        let zip_path = dir.path().join("pelna.zip");
        let extras = ProfileZipExtras {
            name: "Jan".into(),
            avatar: Some("2".into()),
            avatar_file: None,
            ui_settings: Some("{\"lego-warehouse-locale\":\"en\"}".into()),
        };
        db_a.export_zip(&zip_path, "profil12", Some(&extras)).unwrap();
        db_a.close();
        let db_b = Database::open(&b_path).unwrap();
        let ui = db_b
            .restore_archive(&zip_path, "profil12", None)
            .unwrap()
            .unwrap();
        assert!(ui.contains("lego-warehouse-locale"));
        assert_eq!(
            std::fs::read(db_b.accounting_docs_dir().join("rachunek.txt")).unwrap(),
            b"fv"
        );
    }

    #[test]
    fn zip_restore_renames_profile_and_sets_password() {
        let dir = tempdir().unwrap();
        let config = dir.path().join("config");
        let data = dir.path().join("data");
        std::fs::create_dir_all(&config).unwrap();
        std::fs::create_dir_all(&data).unwrap();
        crate::db::profiles::prepare(&config, &data).unwrap();
        let created = crate::db::profiles::create(&config, &data, "Domyślny").unwrap();
        let db_path = dir.path().join("src").join("warehouse.sqlite");
        std::fs::create_dir_all(db_path.parent().unwrap()).unwrap();
        let db = Database::open(&db_path).unwrap();
        let zip_path = dir.path().join("profil.zip");
        let extras = ProfileZipExtras {
            name: "Jan".into(),
            avatar: Some("3".into()),
            avatar_file: None,
            ui_settings: None,
        };
        db.export_zip(&zip_path, "profil12", Some(&extras)).unwrap();
        db.restore_archive(&zip_path, "profil12", Some((config.as_path(), created.id.as_str())))
            .unwrap();
        let restored = crate::db::profiles::get(&config, &created.id).unwrap();
        assert_eq!(restored.name, "Jan");
        assert_eq!(restored.avatar.as_deref(), Some("3"));
        assert!(restored.has_password);
        assert!(crate::db::profiles::password_matches(&config, &created.id, "profil12").unwrap());
    }

    #[test]
    fn replace_with_keeps_account_key_for_backup() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("warehouse.sqlite");
        let secrets = dir.path().join("secrets");
        let backups = dir.path().join("backups");
        let opened = Database::open_with_layout(&db_path, &secrets, &backups).unwrap();
        let shell = Database::closed();
        shell.replace_with(opened).unwrap();
        shell.create_local_backup().unwrap();
    }

    #[test]
    fn apply_data_paths_copies_even_if_source_file_was_unlinked() {
        let dir = tempdir().unwrap();
        let src_dir = dir.path().join("old");
        let dest_dir = dir.path().join("new");
        std::fs::create_dir_all(&src_dir).unwrap();
        let src_db = src_dir.join("warehouse.sqlite");
        let db = Database::open_with_layout(
            &src_db,
            src_dir.join("secrets"),
            src_dir.join("backups"),
        )
        .unwrap();
        db.with_conn(|conn| {
            conn.execute("CREATE TABLE IF NOT EXISTS reset_probe (id INTEGER)", [])?;
            conn.execute("INSERT INTO reset_probe (id) VALUES (7)", [])?;
            Ok(())
        })
        .unwrap();
        db.with_conn(|conn| {
            conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            Ok(())
        })
        .unwrap();
        std::fs::remove_file(&src_db).unwrap();
        let dest_db = dest_dir.join("warehouse.sqlite");
        let result = db
            .apply_data_paths(
                dir.path(),
                dest_db.to_str().unwrap(),
                dest_dir.join("secrets").to_str().unwrap(),
                dest_dir.join("backups").to_str().unwrap(),
            )
            .unwrap();
        assert!(result.needs_relaunch);
        assert!(dest_db.is_file());
        let copied = Connection::open(&dest_db).unwrap();
        let value: i64 = copied
            .query_row("SELECT id FROM reset_probe", [], |row| row.get(0))
            .unwrap();
        assert_eq!(value, 7);
    }

    #[test]
    fn apply_data_root_creates_named_subfolders() {
        let dir = tempdir().unwrap();
        let src_dir = dir.path().join("old");
        let root = dir.path().join("magazyn");
        std::fs::create_dir_all(src_dir.join("catalog-images")).unwrap();
        std::fs::create_dir_all(src_dir.join("accounting-docs")).unwrap();
        std::fs::create_dir_all(src_dir.join("backups")).unwrap();
        std::fs::write(src_dir.join("catalog-images").join("sku.jpg"), b"img").unwrap();
        std::fs::write(src_dir.join("accounting-docs").join("fv.lw1"), b"doc").unwrap();
        std::fs::write(src_dir.join("backups").join("warehouse-1.sqlite"), b"bak").unwrap();
        let src_db = src_dir.join("warehouse.sqlite");
        let db = Database::open_with_layout(
            &src_db,
            src_dir.join("secrets"),
            src_dir.join("backups"),
        )
        .unwrap();
        db.apply_data_root(dir.path(), root.to_str().unwrap()).unwrap();
        assert!(root.join("baza").join("warehouse.sqlite").is_file());
        assert!(root.join("klucz").is_dir());
        assert!(root.join("kopie").join("warehouse-1.sqlite").is_file());
        assert!(root.join("grafiki").join("sku.jpg").is_file());
        assert!(root.join("dokumenty").join("fv.lw1").is_file());
        let opened = Database::open_with_layout(
            root.join("baza").join("warehouse.sqlite"),
            root.join("klucz"),
            root.join("kopie"),
        )
        .unwrap();
        assert_eq!(
            opened.resolved_catalog_images_dir(),
            root.join("grafiki")
        );
        assert_eq!(
            opened.resolved_accounting_docs_dir(),
            root.join("dokumenty")
        );
    }
}
