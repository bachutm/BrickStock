use crate::commands::CommandError;
use crate::db::{product_types::CustomProductType, products::Product, Database};
use crate::services;
use crate::validation::ProductInput;
use serde::Deserialize;
use tauri::State;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListProductsArgs {
    pub query: Option<String>,
    pub product_type: Option<String>,
    pub sort_by: Option<String>,
    pub sort_dir: Option<String>,
}

#[tauri::command]
pub fn count_products(db: State<'_, Database>) -> Result<i64, CommandError> {
    Ok(services::product_count(&db)?)
}

#[tauri::command]
pub fn list_products(
    db: State<'_, Database>,
    args: ListProductsArgs,
) -> Result<Vec<Product>, CommandError> {
    Ok(services::list_products(
        &db,
        args.query,
        args.product_type,
        args.sort_by,
        args.sort_dir,
    )?)
}

#[tauri::command]
pub fn list_wishlist(db: State<'_, Database>) -> Result<Vec<Product>, CommandError> {
    Ok(services::list_wishlist(&db)?)
}

#[tauri::command]
pub fn mark_wanted(
    db: State<'_, Database>,
    id: i64,
    wanted: bool,
    wanted_price_grosze: Option<i64>,
) -> Result<Product, CommandError> {
    Ok(services::mark_wanted(&db, id, wanted, wanted_price_grosze)?)
}

#[tauri::command]
pub fn get_product(db: State<'_, Database>, id: i64) -> Result<Product, CommandError> {
    Ok(services::get_product(&db, id)?)
}

#[tauri::command]
pub fn create_product(
    db: State<'_, Database>,
    input: ProductInput,
) -> Result<Product, CommandError> {
    Ok(services::create_product(&db, input)?)
}

#[tauri::command]
pub fn update_product(
    db: State<'_, Database>,
    id: i64,
    input: ProductInput,
) -> Result<Product, CommandError> {
    Ok(services::update_product(&db, id, input)?)
}

#[tauri::command]
pub fn delete_product(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(services::delete_product(&db, id)?)
}

#[tauri::command]
pub fn list_custom_product_types(
    db: State<'_, Database>,
) -> Result<Vec<CustomProductType>, CommandError> {
    Ok(services::list_custom_product_types(&db)?)
}

#[tauri::command]
pub fn create_custom_product_type(
    db: State<'_, Database>,
    name: String,
) -> Result<CustomProductType, CommandError> {
    Ok(services::create_custom_product_type(&db, name)?)
}

#[tauri::command]
pub fn delete_custom_product_type(
    db: State<'_, Database>,
    id: i64,
) -> Result<(), CommandError> {
    Ok(services::delete_custom_product_type(&db, id)?)
}
