pub mod accounting;
pub mod api_cancel;
pub mod api_quota;
pub mod backup;
pub mod customers;
pub mod layout;
pub mod profiles;
pub mod exchange;
pub mod import_csv;
pub mod list_mode;
pub mod inventory;
pub mod locations;
mod migrate;
pub mod product_types;
pub mod products;
pub mod purchases;
pub mod receipts;
pub mod reports;
pub mod sales;
pub mod stocktake;
pub(crate) mod secret;
pub mod settings;

#[cfg(test)]
mod perf;
#[cfg(test)]
mod e2e_warehouse;
#[cfg(test)]
mod contract;

pub use migrate::{migrate, MigrationError};

/// Numer z magazynem: `PZ 1/Kolekcja/2026`. Brak magazynu → `0`.
pub fn allocate_doc_number_at(
    conn: &Connection,
    kind: &str,
    date: &str,
    location_id: Option<i64>,
) -> Result<String, DbError> {
    let kind = kind.trim().to_uppercase();
    if kind.is_empty() {
        return Err(DbError::Business("Typ dokumentu".into()));
    }
    let year: i64 = date
        .get(..4)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| DbError::Business("Data dokumentu".into()))?;
    let n: i64 = conn.query_row(
        "INSERT INTO doc_counters (kind, year, last_n) VALUES (?1, ?2, 1)
         ON CONFLICT(kind, year) DO UPDATE SET last_n = last_n + 1
         RETURNING last_n",
        params![kind, year],
        |row| row.get(0),
    )?;
    let warehouse = warehouse_doc_token(conn, location_id)?;
    Ok(format!("{kind} {n}/{warehouse}/{year}"))
}

pub fn warehouse_doc_token(conn: &Connection, location_id: Option<i64>) -> Result<String, DbError> {
    let Some(id) = location_id.filter(|id| *id > 0) else {
        return Ok("0".into());
    };
    let raw: String = conn
        .query_row(
            "SELECT COALESCE(NULLIF(TRIM(code), ''), NULLIF(TRIM(name), ''), CAST(id AS TEXT))
             FROM locations WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .unwrap_or_else(|_| id.to_string());
    let token: String = raw
        .chars()
        .map(|c| if c == '/' || c.is_whitespace() { '-' } else { c })
        .collect();
    Ok(if token.is_empty() { "0".into() } else { token })
}

pub fn today_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let (y, m, d) = civil_from_unix_days((secs / 86_400) as i64);
    format!("{y:04}-{m:02}-{d:02}")
}

fn civil_from_unix_days(days_since_epoch: i64) -> (i32, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let y = (if m <= 2 { y + 1 } else { y }) as i32;
    (y, m, d)
}

use rusqlite::{params, Connection, OpenFlags};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("migracja: {0}")]
    Migration(#[from] MigrationError),
    #[error("katalog danych: {0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Business(String),
}

struct LiveDb {
    path: PathBuf,
    backups_dir: PathBuf,
    secrets_dir: PathBuf,
    conn: Mutex<Connection>,
}

pub struct Database {
    live: Mutex<Option<LiveDb>>,
}

impl Database {
    #[cfg(test)]
    pub fn open(path: impl AsRef<Path>) -> Result<Self, DbError> {
        let path = path.as_ref();
        let secrets = path.parent().map(|parent| parent.join("secrets"));
        Self::open_inner(path, secrets.as_deref(), None)
    }

    pub fn open_with_layout(
        path: impl AsRef<Path>,
        secrets_dir: impl AsRef<Path>,
        backups_dir: impl AsRef<Path>,
    ) -> Result<Self, DbError> {
        Self::open_inner(
            path.as_ref(),
            Some(secrets_dir.as_ref()),
            Some(backups_dir.as_ref()),
        )
    }

    fn open_inner(
        path: &Path,
        secrets_dir: Option<&Path>,
        backups_dir: Option<&Path>,
    ) -> Result<Self, DbError> {
        let path = path.to_path_buf();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let backups_dir = backups_dir
            .map(PathBuf::from)
            .or_else(|| path.parent().map(|parent| parent.join("backups")))
            .unwrap_or_else(|| PathBuf::from("backups"));
        std::fs::create_dir_all(&backups_dir)?;
        let secrets_dir = secrets_dir
            .map(PathBuf::from)
            .or_else(|| path.parent().map(|parent| parent.join("secrets")))
            .unwrap_or_else(|| PathBuf::from("secrets"));
        let legacy = path.parent().map(|parent| parent.join("account.key"));
        secret::init_from_dir(&secrets_dir, legacy.as_deref())?;

        let conn = Connection::open_with_flags(
            &path,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_FULL_MUTEX,
        )?;
        configure(&conn)?;
        migrate(&conn)?;

        Ok(Self::from_live(LiveDb {
            path,
            backups_dir,
            secrets_dir,
            conn: Mutex::new(conn),
        }))
    }

    pub fn closed() -> Self {
        Self {
            live: Mutex::new(None),
        }
    }

    fn from_live(live: LiveDb) -> Self {
        Self {
            live: Mutex::new(Some(live)),
        }
    }

    /// Zamyka połączenie i klucz szyfrowania. Pliku bazy nie rusza.
    pub fn close(&self) {
        if let Ok(mut slot) = self.live.lock() {
            if let Some(live) = slot.take() {
                if let Ok(conn) = live.conn.lock() {
                    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
                }
            }
        }
        secret::clear_key();
    }

    /// Podmienia otwartą bazę. Poprzednie połączenie jest zamykane.
    /// Klucza nie kasuje: `next` już wczytał klucz nowego profilu.
    pub fn replace_with(&self, next: Database) -> Result<(), DbError> {
        let next_live = next
            .live
            .into_inner()
            .map_err(|_| DbError::Business("mutex bazy zatruty".into()))?;
        let mut slot = self
            .live
            .lock()
            .map_err(|_| DbError::Business("mutex bazy zatruty".into()))?;
        if let Some(live) = slot.take() {
            if let Ok(conn) = live.conn.lock() {
                let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            }
        }
        *slot = next_live;
        Ok(())
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, DbError> {
        secret::init_ephemeral();
        let conn = Connection::open_in_memory()?;
        configure(&conn)?;
        migrate(&conn)?;
        Ok(Self::from_live(LiveDb {
            path: PathBuf::from(":memory:"),
            backups_dir: PathBuf::from("/tmp/lego-warehouse-backups-test"),
            secrets_dir: PathBuf::from("/tmp/lego-warehouse-secrets-test"),
            conn: Mutex::new(conn),
        }))
    }

    pub fn db_path(&self) -> PathBuf {
        self.live
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().map(|live| live.path.clone()))
            .unwrap_or_default()
    }

    pub fn secrets_dir(&self) -> PathBuf {
        self.live
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().map(|live| live.secrets_dir.clone()))
            .unwrap_or_default()
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.live
            .lock()
            .ok()
            .and_then(|slot| slot.as_ref().map(|live| live.backups_dir.clone()))
            .unwrap_or_default()
    }

    pub(crate) fn with_live_conn<T>(
        &self,
        f: impl FnOnce(&Path, &Mutex<Connection>) -> Result<T, DbError>,
    ) -> Result<T, DbError> {
        let slot = self
            .live
            .lock()
            .map_err(|_| DbError::Business("mutex bazy zatruty".into()))?;
        let live = slot
            .as_ref()
            .ok_or_else(|| DbError::Business("Najpierw wybierz profil".into()))?;
        f(&live.path, &live.conn)
    }

    pub fn with_conn<T>(
        &self,
        f: impl FnOnce(&Connection) -> Result<T, DbError>,
    ) -> Result<T, DbError> {
        self.with_live_conn(|_, conn| {
            let conn = conn.lock().expect("mutex bazy zatruty");
            f(&conn)
        })
    }

    pub fn default_accounting_docs_dir(&self) -> PathBuf {
        self.db_path()
            .parent()
            .map(|parent| parent.join("accounting-docs"))
            .unwrap_or_else(|| PathBuf::from("accounting-docs"))
    }

    pub fn accounting_docs_dir(&self) -> PathBuf {
        self.resolved_accounting_docs_dir()
    }

    pub fn resolved_accounting_docs_dir(&self) -> PathBuf {
        let custom = self
            .with_conn(|conn| {
                crate::db::settings::get_setting(conn, crate::db::settings::ACCOUNTING_DOCS_DIR_KEY)
            })
            .ok()
            .flatten();
        match custom {
            Some(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
            _ => self.default_accounting_docs_dir(),
        }
    }

    pub fn set_accounting_docs_dir(&self, path: Option<&str>) -> Result<PathBuf, DbError> {
        let dir = match path.map(str::trim).filter(|v| !v.is_empty()) {
            Some(raw) => {
                let dir = PathBuf::from(raw);
                std::fs::create_dir_all(&dir)?;
                self.with_conn(|conn| {
                    crate::db::settings::set_setting(
                        conn,
                        crate::db::settings::ACCOUNTING_DOCS_DIR_KEY,
                        &dir.display().to_string(),
                    )
                })?;
                dir
            }
            None => {
                self.with_conn(|conn| {
                    crate::db::settings::delete_setting(
                        conn,
                        crate::db::settings::ACCOUNTING_DOCS_DIR_KEY,
                    )
                })?;
                self.default_accounting_docs_dir()
            }
        };
        std::fs::create_dir_all(&dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
        }
        Ok(dir)
    }

    pub fn default_catalog_images_dir(&self) -> PathBuf {
        self.db_path()
            .parent()
            .map(|parent| parent.join("catalog-images"))
            .unwrap_or_else(|| PathBuf::from("catalog-images"))
    }

    pub fn resolved_catalog_images_dir(&self) -> PathBuf {
        let custom = self
            .with_conn(|conn| crate::db::settings::get_setting(conn, crate::db::settings::CATALOG_IMAGES_DIR_KEY))
            .ok()
            .flatten();
        match custom {
            Some(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
            _ => self.default_catalog_images_dir(),
        }
    }

    pub fn set_catalog_images_dir(&self, path: Option<&str>) -> Result<PathBuf, DbError> {
        let dir = match path.map(str::trim).filter(|v| !v.is_empty()) {
            Some(raw) => {
                let dir = PathBuf::from(raw);
                std::fs::create_dir_all(&dir)?;
                self.with_conn(|conn| {
                    crate::db::settings::set_setting(
                        conn,
                        crate::db::settings::CATALOG_IMAGES_DIR_KEY,
                        &dir.display().to_string(),
                    )
                })?;
                dir
            }
            None => {
                self.with_conn(|conn| {
                    crate::db::settings::delete_setting(
                        conn,
                        crate::db::settings::CATALOG_IMAGES_DIR_KEY,
                    )
                })?;
                self.default_catalog_images_dir()
            }
        };
        std::fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    /// Kasuje pobrane jpg/png katalogu. Tylko absolutna ścieżka — nie rusza cwd.
    pub fn clear_catalog_images(&self) -> Result<(), DbError> {
        let dir = self.resolved_catalog_images_dir();
        if !dir.is_absolute() || !dir.is_dir() {
            return Ok(());
        }
        for entry in std::fs::read_dir(&dir)? {
            let path = entry?.path();
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase());
            let ok = matches!(ext.as_deref(), Some("jpg" | "jpeg" | "png" | "webp"));
            if path.is_file() && ok {
                let _ = std::fs::remove_file(path);
            }
        }
        Ok(())
    }

    pub fn schema_version(&self) -> Result<i64, DbError> {
        self.with_conn(|conn| {
            let version: i64 = conn.query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                [],
                |row| row.get(0),
            )?;
            Ok(version)
        })
    }
}

pub(crate) fn configure(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
        ",
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn migrates_memory_db_to_version_1() {
        let db = Database::open_in_memory().expect("open");
        assert_eq!(db.schema_version().unwrap(), 30);
        db.with_conn(|conn| {
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='products'",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(count, 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn migrates_file_db_and_is_idempotent() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("warehouse.sqlite");
        let db = Database::open(&path).expect("open");
        assert_eq!(db.schema_version().unwrap(), 30);
        drop(db);

        let db2 = Database::open(&path).expect("reopen");
        assert_eq!(db2.schema_version().unwrap(), 30);
        assert!(path.is_file());

        db2.with_conn(|conn| {
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES ('1', 'A', 'SET')",
                [],
            )?;
            let product_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (?1, '1.001', 4242)",
                [product_id],
            )?;
            conn.execute(
                "INSERT INTO price_history (inventory_item_id, market_value_grosze, note)
                 VALUES (1, 5000, 'aktualizacja wyceny')",
                [],
            )?;
            Ok(())
        })
        .unwrap();
        drop(db2);

        let db3 = Database::open(&path).unwrap();
        assert_eq!(db3.schema_version().unwrap(), 30);
        db3.with_conn(|conn| {
            let (price, extra): (i64, i64) = conn.query_row(
                "SELECT purchase_price_grosze, allocated_extra_grosze FROM inventory_items",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            assert_eq!(price, 4242);
            assert_eq!(extra, 0);
            let history: i64 = conn.query_row(
                "SELECT COUNT(*) FROM price_history",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(history, 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn doc_numbers_are_n_slash_year() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            assert_eq!(allocate_doc_number_at(conn, "PZ", "2026-01-15", None)?, "PZ 1/0/2026");
            assert_eq!(allocate_doc_number_at(conn, "PZ", "2026-12-01", None)?, "PZ 2/0/2026");
            assert_eq!(allocate_doc_number_at(conn, "MM", "2026-03-01", None)?, "MM 1/0/2026");
            assert_eq!(allocate_doc_number_at(conn, "pz", "2025-06-01", None)?, "PZ 1/0/2025");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn money_columns_are_integer_not_real() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let mut stmt = conn
                .prepare("PRAGMA table_info(inventory_items)")
                .unwrap();
            let cols: Vec<(String, String)> = stmt
                .query_map([], |row| {
                    Ok((row.get::<_, String>(1)?, row.get::<_, String>(2)?))
                })
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            let price = cols
                .iter()
                .find(|(name, _)| name == "purchase_price_grosze")
                .expect("kolumna ceny");
            assert_eq!(price.1.to_uppercase(), "INTEGER");
            let extra = cols
                .iter()
                .find(|(name, _)| name == "allocated_extra_grosze")
                .expect("kolumna dostawy");
            assert_eq!(extra.1.to_uppercase(), "INTEGER");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn instance_number_must_be_unique() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES (?1, ?2, ?3)",
                ("75301", "Luke", "SET"),
            )?;
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (1, '75301.001', 1000)",
                [],
            )?;
            let err = conn
                .execute(
                    "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                     VALUES (1, '75301.001', 2000)",
                    [],
                )
                .unwrap_err();
            assert_eq!(err.sqlite_error_code(), Some(rusqlite::ErrorCode::ConstraintViolation));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn clear_catalog_images_removes_downloaded_files() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("warehouse.sqlite");
        let db = Database::open(&db_path).unwrap();
        let images = db.resolved_catalog_images_dir();
        std::fs::create_dir_all(&images).unwrap();
        let jpg = images.join("75301.jpg");
        std::fs::write(&jpg, [0u8; 120]).unwrap();
        db.clear_catalog_images().unwrap();
        assert!(!jpg.exists());
    }
}
