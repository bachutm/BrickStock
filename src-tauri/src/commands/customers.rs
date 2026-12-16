use crate::commands::CommandError;
use crate::db::{customers::CustomerView, sales::SaleSummary, Database};
use crate::validation::CustomerDraft;
use serde::Deserialize;
use tauri::State;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetBannedArgs {
    pub id: i64,
    pub banned: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetRatingArgs {
    pub sale_id: i64,
    pub rating: Option<i64>,
}

#[tauri::command]
pub fn list_customers(db: State<'_, Database>) -> Result<Vec<CustomerView>, CommandError> {
    Ok(db.with_conn(crate::db::customers::list_customers)?)
}

#[tauri::command]
pub fn create_customer(
    db: State<'_, Database>,
    draft: CustomerDraft,
) -> Result<CustomerView, CommandError> {
    let id = db.with_conn(|conn| crate::db::customers::insert_customer(conn, &draft))?;
    db.with_conn(|conn| {
        crate::db::customers::get_customer(conn, id)?
            .ok_or_else(|| crate::db::DbError::Business("Nie znaleziono klienta".into()))
    })
    .map_err(CommandError::from)
}

#[tauri::command]
pub fn update_customer(
    db: State<'_, Database>,
    id: i64,
    draft: CustomerDraft,
) -> Result<CustomerView, CommandError> {
    db.with_conn(|conn| crate::db::customers::update_customer(conn, id, &draft))?;
    db.with_conn(|conn| {
        crate::db::customers::get_customer(conn, id)?
            .ok_or_else(|| crate::db::DbError::Business("Nie znaleziono klienta".into()))
    })
    .map_err(CommandError::from)
}

#[tauri::command]
pub fn delete_customer(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(db.with_conn(|conn| crate::db::customers::delete_customer(conn, id))?)
}

#[tauri::command]
pub fn set_customer_banned(
    db: State<'_, Database>,
    args: SetBannedArgs,
) -> Result<CustomerView, CommandError> {
    db.with_conn(|conn| crate::db::customers::set_customer_banned(conn, args.id, args.banned))?;
    db.with_conn(|conn| {
        crate::db::customers::get_customer(conn, args.id)?
            .ok_or_else(|| crate::db::DbError::Business("Nie znaleziono klienta".into()))
    })
    .map_err(CommandError::from)
}

#[tauri::command]
pub fn list_customer_sales(
    db: State<'_, Database>,
    customer_id: i64,
) -> Result<Vec<SaleSummary>, CommandError> {
    Ok(db.with_conn(|conn| crate::db::sales::list_sales_for_customer(conn, customer_id))?)
}

#[tauri::command]
pub fn set_sale_customer_rating(
    db: State<'_, Database>,
    args: SetRatingArgs,
) -> Result<(), CommandError> {
    Ok(db.with_conn(|conn| {
        crate::db::sales::set_customer_rating(conn, args.sale_id, args.rating)
    })?)
}
