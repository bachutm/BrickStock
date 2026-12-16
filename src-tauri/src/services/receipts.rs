use crate::db::{
    purchases::PurchaseDetail,
    receipts::{self, ReceiptInput},
    Database, DbError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ReceiptServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn create_receipt(
    db: &Database,
    input: ReceiptInput,
) -> Result<PurchaseDetail, ReceiptServiceError> {
    Ok(db.with_conn(|conn| receipts::create_receipt(conn, &input))?)
}
