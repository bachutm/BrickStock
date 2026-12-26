use crate::db::{
    reports::{
        self, CustomerChart, DashboardStats, FinanceMonth, FinancialReport, StockMovementRow,
        WarehouseReportRow,
    },
    Database, DbError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ReportServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn dashboard_stats(
    db: &Database,
    location_id: Option<i64>,
) -> Result<DashboardStats, ReportServiceError> {
    Ok(db.with_conn(|conn| reports::dashboard_stats(conn, location_id))?)
}

pub fn financial_report(
    db: &Database,
    location_id: Option<i64>,
    price_source: reports::PriceSource,
) -> Result<FinancialReport, ReportServiceError> {
    Ok(db.with_conn(|conn| reports::financial_report(conn, location_id, price_source))?)
}

pub fn finance_series(db: &Database, range: Option<&str>) -> Result<Vec<FinanceMonth>, ReportServiceError> {
    Ok(db.with_conn(|conn| reports::finance_series(conn, range))?)
}

pub fn customer_chart(db: &Database) -> Result<Vec<CustomerChart>, ReportServiceError> {
    Ok(db.with_conn(reports::customer_chart)?)
}

pub fn warehouse_reports(
    db: &Database,
    price_source: reports::PriceSource,
) -> Result<Vec<WarehouseReportRow>, ReportServiceError> {
    Ok(db.with_conn(|conn| reports::warehouse_reports(conn, price_source))?)
}

pub fn list_stock_movements(
    db: &Database,
    limit: Option<i64>,
    inventory_item_id: Option<i64>,
) -> Result<Vec<StockMovementRow>, ReportServiceError> {
    let limit = limit.unwrap_or(200).clamp(1, 1000);
    Ok(db.with_conn(|conn| {
        reports::list_stock_movements(conn, limit, inventory_item_id)
    })?)
}

pub fn delete_stock_movement(db: &Database, id: i64) -> Result<(), ReportServiceError> {
    let deleted = db.with_conn(|conn| reports::delete_stock_movement(conn, id))?;
    if !deleted {
        return Err(ReportServiceError::Db(DbError::Business(
            "Nie znaleziono wpisu historii".into(),
        )));
    }
    Ok(())
}

pub fn update_market_value(
    db: &Database,
    inventory_item_id: i64,
    market_value_grosze: i64,
    note: Option<String>,
) -> Result<(), ReportServiceError> {
    Ok(db.with_conn(|conn| {
        reports::update_market_value(
            conn,
            inventory_item_id,
            market_value_grosze,
            note.as_deref(),
        )
    })?)
}
