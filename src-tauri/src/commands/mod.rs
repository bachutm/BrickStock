pub mod accounting;
pub mod backup;
pub mod customers;
pub mod exchange;
pub mod import_csv;
pub mod inventory;
pub mod locations;
pub mod profiles;
pub mod products;
pub mod purchases;
pub mod receipts;
pub mod reports;
pub mod sales;
pub mod stocktake;
pub mod settings;

use crate::db::{Database, DbError};
use crate::services::{
    AccountingServiceError, BackupServiceError, ExchangeServiceError, ExternalApiError,
    ImportServiceError, InventoryServiceError, LocationServiceError, ProductServiceError,
    PurchaseServiceError, ReceiptServiceError, ReportServiceError, SaleServiceError,
    SettingsServiceError, StocktakeServiceError,
};
use serde::Serialize;
use tauri::State;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbStatus {
    pub path: String,
    pub schema_version: i64,
    pub ok: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    pub message: String,
}

impl From<DbError> for CommandError {
    fn from(value: DbError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<ProductServiceError> for CommandError {
    fn from(value: ProductServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<InventoryServiceError> for CommandError {
    fn from(value: InventoryServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<PurchaseServiceError> for CommandError {
    fn from(value: PurchaseServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<SaleServiceError> for CommandError {
    fn from(value: SaleServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<ReportServiceError> for CommandError {
    fn from(value: ReportServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<LocationServiceError> for CommandError {
    fn from(value: LocationServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<BackupServiceError> for CommandError {
    fn from(value: BackupServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<ImportServiceError> for CommandError {
    fn from(value: ImportServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<ExchangeServiceError> for CommandError {
    fn from(value: ExchangeServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<ReceiptServiceError> for CommandError {
    fn from(value: ReceiptServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<SettingsServiceError> for CommandError {
    fn from(value: SettingsServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<ExternalApiError> for CommandError {
    fn from(value: ExternalApiError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<AccountingServiceError> for CommandError {
    fn from(value: AccountingServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<StocktakeServiceError> for CommandError {
    fn from(value: StocktakeServiceError) -> Self {
        Self {
            message: value.to_string(),
        }
    }
}

impl From<String> for CommandError {
    fn from(message: String) -> Self {
        Self { message }
    }
}

pub(crate) async fn spawn_cmd<T, E, F>(work: F) -> Result<T, CommandError>
where
    T: Send + 'static,
    E: Into<CommandError> + Send + 'static,
    F: FnOnce() -> Result<T, E> + Send + 'static,
{
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(err)) => Err(err.into()),
        Err(err) => Err(CommandError {
            message: err.to_string(),
        }),
    }
}

#[tauri::command]
pub fn db_status(db: State<'_, Database>) -> Result<DbStatus, CommandError> {
    let schema_version = db.schema_version()?;
    Ok(DbStatus {
        path: db.db_path().display().to_string(),
        schema_version,
        ok: schema_version >= 3,
    })
}

#[tauri::command]
pub fn open_data_location(
    db: State<'_, Database>,
    kind: String,
) -> Result<(), CommandError> {
    let paths = db.data_paths();
    let target = match kind.trim() {
        "db" => std::path::PathBuf::from(&paths.db_path)
            .parent()
            .map(|parent| parent.to_path_buf())
            .unwrap_or_else(|| std::path::PathBuf::from(&paths.db_path)),
        "secrets" => std::path::PathBuf::from(&paths.secrets_dir),
        "backups" => std::path::PathBuf::from(&paths.backups_dir),
        "images" => std::path::PathBuf::from(&paths.catalog_images_dir),
        "docs" => std::path::PathBuf::from(&paths.accounting_docs_dir),
        _ => {
            return Err(CommandError {
                message: "Nieznana lokalizacja danych".into(),
            });
        }
    };
    if kind.trim() == "docs" || kind.trim() == "images" {
        let _ = std::fs::create_dir_all(&target);
    }
    if !target.exists() {
        return Err(CommandError {
            message: format!("Brak ścieżki: {}", target.display()),
        });
    }
    open::that(&target).map_err(|err| CommandError {
        message: format!("Nie udało się otworzyć folderu: {err}"),
    })?;
    Ok(())
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), CommandError> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err(CommandError {
            message: "Dozwolone tylko http(s)".into(),
        });
    }
    open::that(trimmed).map_err(|err| CommandError {
        message: format!("Nie udało się otworzyć przeglądarki: {err}"),
    })?;
    Ok(())
}

#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), CommandError> {
    let path = std::path::PathBuf::from(path.trim());
    if !path.is_absolute() {
        return Err(CommandError {
            message: "Ścieżka zapisu musi być pełna".into(),
        });
    }
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if !ext.eq_ignore_ascii_case("svg") {
        return Err(CommandError {
            message: "Można zapisać tylko plik SVG".into(),
        });
    }
    std::fs::write(&path, contents).map_err(|err| CommandError {
        message: format!("Nie udało się zapisać pliku: {err}"),
    })?;
    Ok(())
}
