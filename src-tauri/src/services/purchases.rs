use crate::db::{
    purchases::{self, PurchaseDetail, PurchaseSummary},
    Database, DbError,
};
use crate::validation::{validate_purchase_input, PurchaseInput, PurchaseValidationError};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum PurchaseServiceError {
    #[error("{0}")]
    Validation(#[from] PurchaseValidationError),
    #[error("Nie znaleziono zakupu")]
    NotFound,
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn list_purchases(
    db: &Database,
    limit: Option<i64>,
) -> Result<Vec<PurchaseSummary>, PurchaseServiceError> {
    let limit = limit.unwrap_or(100).clamp(1, 500);
    Ok(db.with_conn(|conn| purchases::list_purchases(conn, limit))?)
}

pub fn get_purchase(db: &Database, id: i64) -> Result<PurchaseDetail, PurchaseServiceError> {
    db.with_conn(|conn| purchases::get_purchase(conn, id))?
        .ok_or(PurchaseServiceError::NotFound)
}

pub fn create_purchase(
    db: &Database,
    input: PurchaseInput,
) -> Result<PurchaseDetail, PurchaseServiceError> {
    let validated = validate_purchase_input(&input)?;
    let id = db.with_conn(|conn| purchases::create_purchase(conn, &validated))?;
    get_purchase(db, id)
}

pub fn update_purchase_meta(
    db: &Database,
    id: i64,
    vendor: Option<String>,
    purchase_date: String,
    notes: Option<String>,
) -> Result<PurchaseDetail, PurchaseServiceError> {
    db.with_conn(|conn| {
        purchases::update_purchase_meta(
            conn,
            id,
            vendor.as_deref(),
            &purchase_date,
            notes.as_deref(),
        )
    })?;
    get_purchase(db, id)
}

pub fn update_purchase_items(
    db: &Database,
    id: i64,
    items: Vec<crate::db::purchases::PurchaseItemEdit>,
) -> Result<PurchaseDetail, PurchaseServiceError> {
    db.with_conn(|conn| purchases::update_purchase_items(conn, id, &items))?;
    get_purchase(db, id)
}

pub fn delete_receipt(db: &Database, id: i64) -> Result<(), PurchaseServiceError> {
    db.with_conn(|conn| purchases::delete_receipt(conn, id))?;
    Ok(())
}
