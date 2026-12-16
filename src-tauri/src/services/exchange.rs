use crate::db::{
    exchange,
    import_csv::{ExportResult, ImportPreview, ImportResult},
    list_mode::ListMode,
    Database, DbError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ExchangeServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn export_rebrickable_csv(
    db: &Database,
    path: String,
    mode: String,
) -> Result<ExportResult, ExchangeServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| exchange::export_rebrickable_csv(conn, path.as_ref(), mode))?)
}

pub fn preview_rebrickable_csv(
    db: &Database,
    path: String,
    mode: String,
) -> Result<ImportPreview, ExchangeServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| exchange::preview_rebrickable_csv(conn, path.as_ref(), mode))?)
}

pub fn import_rebrickable_csv(
    db: &Database,
    path: String,
    location_id: Option<i64>,
    mode: String,
) -> Result<ImportResult, ExchangeServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| {
        exchange::import_rebrickable_csv(conn, path.as_ref(), location_id, mode)
    })?)
}

pub fn export_bricklink_xml(
    db: &Database,
    path: String,
    mode: String,
) -> Result<ExportResult, ExchangeServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| exchange::export_bricklink_xml(conn, path.as_ref(), mode))?)
}

pub fn preview_bricklink_xml(
    db: &Database,
    path: String,
    mode: String,
) -> Result<ImportPreview, ExchangeServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| exchange::preview_bricklink_xml(conn, path.as_ref(), mode))?)
}

pub fn import_bricklink_xml(
    db: &Database,
    path: String,
    location_id: Option<i64>,
    mode: String,
) -> Result<ImportResult, ExchangeServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| {
        exchange::import_bricklink_xml(conn, path.as_ref(), location_id, mode)
    })?)
}
