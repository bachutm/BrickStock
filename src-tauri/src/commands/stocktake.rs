use crate::commands::CommandError;
use crate::db::{
    stocktake::{CountLine, NewStocktake, StocktakeDetail, StocktakeSummary, SurplusInput},
    Database,
};
use crate::services::stocktake;
use tauri::State;

#[tauri::command]
pub fn list_stocktakes(db: State<'_, Database>) -> Result<Vec<StocktakeSummary>, CommandError> {
    Ok(stocktake::list_stocktakes(&db)?)
}

#[tauri::command]
pub fn get_stocktake(db: State<'_, Database>, id: i64) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::get_stocktake(&db, id)?)
}

#[tauri::command]
pub fn create_stocktake(
    db: State<'_, Database>,
    input: NewStocktake,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::create_stocktake(&db, input)?)
}

#[tauri::command]
pub fn mark_stocktake_line(
    db: State<'_, Database>,
    stocktake_id: i64,
    code: String,
    found_state: String,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::mark_line(&db, stocktake_id, &code, &found_state)?)
}

#[tauri::command]
pub fn add_stocktake_surplus(
    db: State<'_, Database>,
    input: SurplusInput,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::add_surplus(&db, input)?)
}

#[tauri::command]
pub fn set_stocktake_counts(
    db: State<'_, Database>,
    stocktake_id: i64,
    counts: Vec<CountLine>,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::set_stocktake_counts(&db, stocktake_id, counts)?)
}

#[tauri::command]
pub fn approve_stocktake(
    db: State<'_, Database>,
    id: i64,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::approve_stocktake(&db, id)?)
}

#[tauri::command]
pub fn cancel_stocktake(
    db: State<'_, Database>,
    id: i64,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::cancel_stocktake(&db, id)?)
}

#[tauri::command]
pub fn undo_stocktake(
    db: State<'_, Database>,
    id: i64,
) -> Result<StocktakeDetail, CommandError> {
    Ok(stocktake::undo_stocktake(&db, id)?)
}
