use crate::commands::CommandError;
use crate::db::{
    inventory::{
        CatalogImage, InventoryCounts, InventoryItem, InventoryPhotoData, InventoryPhotoMeta,
        PriceHistoryRow,
    },
    Database,
};
use crate::services::inventory;
use crate::validation::{InventoryCreateInput, InventoryUpdateInput};
use serde::Deserialize;
use tauri::State;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListInventoryArgs {
    pub query: Option<String>,
    pub status: Option<String>,
    pub product_id: Option<i64>,
    pub location_id: Option<i64>,
    pub product_type: Option<String>,
    pub series: Option<String>,
    pub condition_label: Option<String>,
    pub has_photos: Option<bool>,
    pub sort_by: Option<String>,
    pub sort_dir: Option<String>,
}

#[tauri::command]
pub fn inventory_counts(db: State<'_, Database>) -> Result<InventoryCounts, CommandError> {
    Ok(inventory::inventory_counts(&db)?)
}

#[tauri::command]
pub fn list_inventory(
    db: State<'_, Database>,
    args: ListInventoryArgs,
) -> Result<Vec<InventoryItem>, CommandError> {
    Ok(inventory::list_inventory(
        &db,
        args.query,
        args.status,
        args.product_id,
        args.location_id,
        args.product_type,
        args.series,
        args.condition_label,
        args.has_photos,
        args.sort_by,
        args.sort_dir,
    )?)
}

#[tauri::command]
pub fn get_inventory_item(db: State<'_, Database>, id: i64) -> Result<InventoryItem, CommandError> {
    Ok(inventory::get_inventory_item(&db, id)?)
}

#[tauri::command]
pub fn preview_instance_number(
    db: State<'_, Database>,
    product_id: i64,
) -> Result<String, CommandError> {
    Ok(inventory::preview_instance_number(&db, product_id)?)
}

#[tauri::command]
pub fn create_inventory_item(
    db: State<'_, Database>,
    input: InventoryCreateInput,
) -> Result<InventoryItem, CommandError> {
    Ok(inventory::create_inventory_item(&db, input)?)
}

#[tauri::command]
pub fn update_inventory_item(
    db: State<'_, Database>,
    id: i64,
    input: InventoryUpdateInput,
) -> Result<InventoryItem, CommandError> {
    Ok(inventory::update_inventory_item(&db, id, input)?)
}

#[tauri::command]
pub fn mark_purchase_received_free(
    db: State<'_, Database>,
    purchase_id: i64,
) -> Result<(), CommandError> {
    db.with_conn(|conn| crate::db::inventory::mark_purchase_received_free(conn, purchase_id))?;
    Ok(())
}

#[tauri::command]
pub fn delete_inventory_item(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(inventory::delete_inventory_item(&db, id)?)
}

#[tauri::command]
pub fn list_inventory_photos(
    db: State<'_, Database>,
    inventory_item_id: i64,
) -> Result<Vec<InventoryPhotoMeta>, CommandError> {
    Ok(inventory::list_inventory_photos(&db, inventory_item_id)?)
}

#[tauri::command]
pub fn get_inventory_photo(
    db: State<'_, Database>,
    id: i64,
) -> Result<InventoryPhotoData, CommandError> {
    Ok(inventory::get_inventory_photo(&db, id)?)
}

#[tauri::command]
pub fn read_catalog_image(
    db: State<'_, Database>,
    sku: String,
) -> Result<Option<CatalogImage>, CommandError> {
    Ok(inventory::read_catalog_image(&db, sku)?)
}

#[tauri::command]
pub fn find_catalog_image_path(
    db: State<'_, Database>,
    sku: String,
) -> Result<Option<String>, CommandError> {
    let dir = db.resolved_catalog_images_dir();
    Ok(db.with_conn(|conn| crate::db::inventory::find_catalog_image_path(conn, &dir, &sku))?)
}

#[tauri::command]
pub fn add_inventory_photo(
    db: State<'_, Database>,
    inventory_item_id: i64,
    source_path: String,
) -> Result<InventoryPhotoMeta, CommandError> {
    Ok(inventory::add_inventory_photo(
        &db,
        inventory_item_id,
        source_path,
    )?)
}

#[tauri::command]
pub fn list_item_price_history(
    db: State<'_, Database>,
    inventory_item_id: i64,
) -> Result<Vec<PriceHistoryRow>, CommandError> {
    Ok(inventory::list_item_price_history(&db, inventory_item_id)?)
}

#[tauri::command]
pub fn list_product_price_history(
    db: State<'_, Database>,
    product_id: i64,
) -> Result<Vec<PriceHistoryRow>, CommandError> {
    Ok(inventory::list_product_price_history(&db, product_id)?)
}

#[tauri::command]
pub fn delete_inventory_photo(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(inventory::delete_inventory_photo(&db, id)?)
}

#[tauri::command]
pub fn set_inventory_display_photo(
    db: State<'_, Database>,
    inventory_item_id: i64,
    photo_id: Option<i64>,
) -> Result<InventoryItem, CommandError> {
    Ok(inventory::set_inventory_display_photo(
        &db,
        inventory_item_id,
        photo_id,
    )?)
}
