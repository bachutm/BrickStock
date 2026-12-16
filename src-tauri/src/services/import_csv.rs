use crate::db::{
    import_csv::{
        self, CsvImportSummary, ExportResult, ImportPreview, ImportResult, UndoImportResult,
    },
    list_mode::ListMode,
    Database, DbError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ImportServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn preview_klockoradar_csv(
    db: &Database,
    path: String,
    mode: String,
) -> Result<ImportPreview, ImportServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| {
        import_csv::preview_klockoradar_csv(conn, path.as_ref(), mode)
    })?)
}

pub fn import_klockoradar_csv(
    db: &Database,
    path: String,
    location_id: Option<i64>,
    mode: String,
) -> Result<ImportResult, ImportServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| {
        import_csv::import_klockoradar_csv(conn, path.as_ref(), location_id, mode)
    })?)
}

pub fn undo_csv_import(
    db: &Database,
    purchase_id: i64,
) -> Result<UndoImportResult, ImportServiceError> {
    Ok(db.with_conn(|conn| import_csv::undo_csv_import(conn, purchase_id))?)
}

pub fn export_klockoradar_csv(
    db: &Database,
    path: String,
    mode: String,
) -> Result<ExportResult, ImportServiceError> {
    let mode = ListMode::parse(&mode)?;
    Ok(db.with_conn(|conn| {
        import_csv::export_klockoradar_csv(conn, path.as_ref(), mode)
    })?)
}

pub fn list_csv_imports(db: &Database) -> Result<Vec<CsvImportSummary>, ImportServiceError> {
    Ok(db.with_conn(import_csv::list_csv_imports)?)
}
