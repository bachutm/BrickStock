use crate::db::{
    stocktake::{self, CountLine, NewStocktake, StocktakeDetail, StocktakeSummary, SurplusInput},
    Database, DbError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum StocktakeServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn list_stocktakes(db: &Database) -> Result<Vec<StocktakeSummary>, StocktakeServiceError> {
    Ok(db.with_conn(stocktake::list_stocktakes)?)
}

pub fn get_stocktake(db: &Database, id: i64) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::get_stocktake(conn, id))?)
}

pub fn create_stocktake(
    db: &Database,
    input: NewStocktake,
) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::create_stocktake(conn, &input))?)
}

pub fn mark_line(
    db: &Database,
    stocktake_id: i64,
    code: &str,
    found_state: &str,
) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::mark_line(conn, stocktake_id, code, found_state))?)
}

pub fn add_surplus(
    db: &Database,
    input: SurplusInput,
) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::add_surplus(conn, &input))?)
}

pub fn set_stocktake_counts(
    db: &Database,
    stocktake_id: i64,
    counts: Vec<CountLine>,
) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::set_stocktake_counts(conn, stocktake_id, &counts))?)
}

pub fn approve_stocktake(db: &Database, id: i64) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::approve_stocktake(conn, id))?)
}

pub fn cancel_stocktake(db: &Database, id: i64) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::cancel_stocktake(conn, id))?)
}

pub fn undo_stocktake(db: &Database, id: i64) -> Result<StocktakeDetail, StocktakeServiceError> {
    Ok(db.with_conn(|conn| stocktake::undo_stocktake(conn, id))?)
}
