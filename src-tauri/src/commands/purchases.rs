use crate::commands::CommandError;
use crate::db::{
    purchases::{PurchaseDetail, PurchaseSummary},
    Database,
};
use crate::services::purchases;
use crate::validation::PurchaseInput;
use tauri::State;

#[tauri::command]
pub fn list_purchases(
    db: State<'_, Database>,
    limit: Option<i64>,
) -> Result<Vec<PurchaseSummary>, CommandError> {
    Ok(purchases::list_purchases(&db, limit)?)
}

#[tauri::command]
pub fn get_purchase(db: State<'_, Database>, id: i64) -> Result<PurchaseDetail, CommandError> {
    Ok(purchases::get_purchase(&db, id)?)
}

#[tauri::command]
pub fn create_purchase(
    db: State<'_, Database>,
    input: PurchaseInput,
) -> Result<PurchaseDetail, CommandError> {
    Ok(purchases::create_purchase(&db, input)?)
}

#[tauri::command]
pub fn update_purchase_meta(
    db: State<'_, Database>,
    id: i64,
    vendor: Option<String>,
    purchase_date: String,
    notes: Option<String>,
) -> Result<PurchaseDetail, CommandError> {
    Ok(purchases::update_purchase_meta(&db, id, vendor, purchase_date, notes)?)
}
