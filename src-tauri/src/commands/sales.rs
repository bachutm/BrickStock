use crate::commands::CommandError;
use crate::db::{
    sales::{SaleDetail, SaleSummary},
    Database,
};
use crate::services::sales;
use crate::validation::SaleInput;
use tauri::State;

#[tauri::command]
pub fn list_sales(
    db: State<'_, Database>,
    limit: Option<i64>,
) -> Result<Vec<SaleSummary>, CommandError> {
    Ok(sales::list_sales(&db, limit)?)
}

#[tauri::command]
pub fn get_sale(db: State<'_, Database>, id: i64) -> Result<SaleDetail, CommandError> {
    Ok(sales::get_sale(&db, id)?)
}

#[tauri::command]
pub fn create_sale(db: State<'_, Database>, input: SaleInput) -> Result<SaleDetail, CommandError> {
    Ok(sales::create_sale(&db, input)?)
}

#[tauri::command]
pub fn update_sale(
    db: State<'_, Database>,
    id: i64,
    input: SaleInput,
) -> Result<SaleDetail, CommandError> {
    Ok(sales::update_sale(&db, id, input)?)
}

#[tauri::command]
pub fn undo_sale(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(sales::undo_sale(&db, id)?)
}

#[tauri::command]
pub fn realized_profit_total(db: State<'_, Database>) -> Result<i64, CommandError> {
    Ok(sales::realized_profit_total(&db)?)
}
