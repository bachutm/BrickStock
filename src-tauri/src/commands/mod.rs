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
