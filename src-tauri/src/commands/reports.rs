use crate::commands::CommandError;
use crate::db::{
    reports::{
        CustomerChart, DashboardStats, FinanceMonth, FinancialReport, PriceSource, StockMovementRow,
        WarehouseReportRow,
    },
    Database,
};
use crate::services::reports;
use serde::Deserialize;
use tauri::State;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMarketValueInput {
    pub inventory_item_id: i64,
    pub market_value_grosze: i64,
    pub note: Option<String>,
}

#[tauri::command]
pub fn dashboard_stats(
    db: State<'_, Database>,
    location_id: Option<i64>,
) -> Result<DashboardStats, CommandError> {
    Ok(reports::dashboard_stats(&db, location_id)?)
}

#[tauri::command]
pub fn financial_report(
    db: State<'_, Database>,
    location_id: Option<i64>,
    price_source: Option<String>,
) -> Result<FinancialReport, CommandError> {
    Ok(reports::financial_report(
        &db,
        location_id,
        PriceSource::parse(price_source.as_deref()),
    )?)
}

#[tauri::command]
pub fn finance_series(
    db: State<'_, Database>,
    range: Option<String>,
) -> Result<Vec<FinanceMonth>, CommandError> {
    Ok(reports::finance_series(&db, range.as_deref())?)
}

#[tauri::command]
pub fn customer_chart(db: State<'_, Database>) -> Result<Vec<CustomerChart>, CommandError> {
    Ok(reports::customer_chart(&db)?)
}

#[tauri::command]
pub fn warehouse_reports(
    db: State<'_, Database>,
    price_source: Option<String>,
) -> Result<Vec<WarehouseReportRow>, CommandError> {
    Ok(reports::warehouse_reports(
        &db,
        PriceSource::parse(price_source.as_deref()),
    )?)
}

#[tauri::command]
pub fn list_stock_movements(
    db: State<'_, Database>,
    limit: Option<i64>,
    inventory_item_id: Option<i64>,
) -> Result<Vec<StockMovementRow>, CommandError> {
    Ok(reports::list_stock_movements(
        &db,
        limit,
        inventory_item_id,
    )?)
}

#[tauri::command]
pub fn delete_stock_movement(
    db: State<'_, Database>,
    id: i64,
) -> Result<(), CommandError> {
    Ok(reports::delete_stock_movement(&db, id)?)
}

#[tauri::command]
pub fn update_market_value(
    db: State<'_, Database>,
    input: UpdateMarketValueInput,
) -> Result<(), CommandError> {
    Ok(reports::update_market_value(
        &db,
        input.inventory_item_id,
        input.market_value_grosze,
        input.note,
    )?)
}
