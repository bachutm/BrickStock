use crate::db::{
    sales::{self, SaleDetail, SaleSummary},
    Database, DbError,
};
use crate::validation::{validate_sale_input, SaleInput, SaleValidationError};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SaleServiceError {
    #[error("{0}")]
    Validation(#[from] SaleValidationError),
    #[error("Nie znaleziono sprzedaży")]
    NotFound,
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn list_sales(db: &Database, limit: Option<i64>) -> Result<Vec<SaleSummary>, SaleServiceError> {
    let limit = limit.unwrap_or(100).clamp(1, 500);
    Ok(db.with_conn(|conn| sales::list_sales(conn, limit))?)
}

pub fn get_sale(db: &Database, id: i64) -> Result<SaleDetail, SaleServiceError> {
    db.with_conn(|conn| sales::get_sale(conn, id))?
        .ok_or(SaleServiceError::NotFound)
}

pub fn create_sale(db: &Database, input: SaleInput) -> Result<SaleDetail, SaleServiceError> {
    let validated = validate_sale_input(&input)?;
    let id = db.with_conn(|conn| sales::create_sale(conn, &validated))?;
    get_sale(db, id)
}

pub fn update_sale(
    db: &Database,
    id: i64,
    input: SaleInput,
) -> Result<SaleDetail, SaleServiceError> {
    let validated = validate_sale_input(&input)?;
    db.with_conn(|conn| sales::update_sale(conn, id, &validated))?;
    get_sale(db, id)
}

pub fn undo_sale(db: &Database, id: i64) -> Result<(), SaleServiceError> {
    db.with_conn(|conn| sales::undo_sale(conn, id))?;
    Ok(())
}

pub fn realized_profit_total(db: &Database) -> Result<i64, SaleServiceError> {
    Ok(db.with_conn(|conn| {
        let total: i64 = conn.query_row(
            "SELECT COALESCE(SUM(si.result_grosze), 0)
             FROM sale_items si
             JOIN sales s ON s.id = si.sale_id
             WHERE s.reversed_at IS NULL",
            [],
            |row| row.get(0),
        )?;
        Ok(total)
    })?)
}
