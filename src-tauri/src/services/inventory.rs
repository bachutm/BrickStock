use crate::db::{
    inventory::{
        self, CatalogImage, DeleteOutcome, InventoryCounts, InventoryItem, InventoryListQuery,
        InventoryPhotoData, InventoryPhotoMeta, PriceHistoryRow,
    },
    products, Database, DbError,
};
use crate::validation::{
    validate_inventory_create, validate_inventory_update, InventoryCreateInput,
    InventoryUpdateInput, InventoryValidationError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum InventoryServiceError {
    #[error("{0}")]
    Validation(#[from] InventoryValidationError),
    #[error("Nie znaleziono egzemplarza")]
    NotFound,
    #[error("Nie znaleziono produktu")]
    ProductNotFound,
    #[error("Nie znaleziono zdjęcia")]
    PhotoNotFound,
    #[error("Nie można usunąć sprzedanego egzemplarza")]
    SoldLocked,
    #[error("Nie można usunąć egzemplarza z historią operacji")]
    HasHistory,
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn inventory_counts(db: &Database) -> Result<InventoryCounts, InventoryServiceError> {
    Ok(db.with_conn(inventory::count_by_status)?)
}

pub fn list_inventory(
    db: &Database,
    query: Option<String>,
    status: Option<String>,
    product_id: Option<i64>,
    location_id: Option<i64>,
    product_type: Option<String>,
    series: Option<String>,
    condition_label: Option<String>,
    has_photos: Option<bool>,
    sort_by: Option<String>,
    sort_dir: Option<String>,
) -> Result<Vec<InventoryItem>, InventoryServiceError> {
    let list_query = InventoryListQuery {
        query,
        status,
        product_id,
        location_id,
        product_type,
        series,
        condition_label,
        has_photos,
        sort_by: sort_by.unwrap_or_else(|| "instance_number".into()),
        sort_dir: sort_dir.unwrap_or_else(|| "asc".into()),
    };
    Ok(db.with_conn(|conn| inventory::list_items(conn, &list_query))?)
}

pub fn get_inventory_item(db: &Database, id: i64) -> Result<InventoryItem, InventoryServiceError> {
    db.with_conn(|conn| inventory::get_item(conn, id))?
        .ok_or(InventoryServiceError::NotFound)
}

pub fn preview_instance_number(
    db: &Database,
    product_id: i64,
) -> Result<String, InventoryServiceError> {
    db.with_conn(|conn| ensure_product_and_allocate(conn, product_id))
        .map_err(map_db)
}

pub fn create_inventory_item(
    db: &Database,
    input: InventoryCreateInput,
) -> Result<InventoryItem, InventoryServiceError> {
    let validated = validate_inventory_create(&input)?;
    let id = db
        .with_conn(|conn| {
            let instance_number = ensure_product_and_allocate(conn, validated.product_id)?;
            inventory::insert_item(conn, &validated, &instance_number)
        })
        .map_err(map_db)?;
    get_inventory_item(db, id)
}

pub fn update_inventory_item(
    db: &Database,
    id: i64,
    input: InventoryUpdateInput,
) -> Result<InventoryItem, InventoryServiceError> {
    let validated = validate_inventory_update(&input)?;
    match db.with_conn(|conn| inventory::update_item(conn, id, &validated))? {
        true => get_inventory_item(db, id),
        false => Err(InventoryServiceError::NotFound),
    }
}

pub fn delete_inventory_item(db: &Database, id: i64) -> Result<(), InventoryServiceError> {
    match db.with_conn(|conn| inventory::delete_item(conn, id))? {
        DeleteOutcome::Deleted => Ok(()),
        DeleteOutcome::NotFound => Err(InventoryServiceError::NotFound),
        DeleteOutcome::SoldLocked => Err(InventoryServiceError::SoldLocked),
        DeleteOutcome::HasHistory => Err(InventoryServiceError::HasHistory),
    }
}

pub fn list_inventory_photos(
    db: &Database,
    inventory_item_id: i64,
) -> Result<Vec<InventoryPhotoMeta>, InventoryServiceError> {
    Ok(db.with_conn(|conn| inventory::list_photos(conn, inventory_item_id))?)
}

pub fn get_inventory_photo(
    db: &Database,
    id: i64,
) -> Result<InventoryPhotoData, InventoryServiceError> {
    db.with_conn(|conn| inventory::get_photo(conn, id))?
        .ok_or(InventoryServiceError::PhotoNotFound)
}

pub fn read_catalog_image(
    db: &Database,
    sku: String,
) -> Result<Option<CatalogImage>, InventoryServiceError> {
    let dir = db.resolved_catalog_images_dir();
    Ok(db.with_conn(|conn| inventory::read_catalog_image(conn, &dir, &sku))?)
}

pub fn add_inventory_photo(
    db: &Database,
    inventory_item_id: i64,
    source_path: String,
) -> Result<InventoryPhotoMeta, InventoryServiceError> {
    Ok(db.with_conn(|conn| {
        inventory::add_photo_from_path(conn, inventory_item_id, &source_path)
    })?)
}

pub fn list_item_price_history(
    db: &Database,
    inventory_item_id: i64,
) -> Result<Vec<PriceHistoryRow>, InventoryServiceError> {
    Ok(db.with_conn(|conn| inventory::list_price_history_for_item(conn, inventory_item_id))?)
}

pub fn list_product_price_history(
    db: &Database,
    product_id: i64,
) -> Result<Vec<PriceHistoryRow>, InventoryServiceError> {
    Ok(db.with_conn(|conn| inventory::list_price_history_for_product(conn, product_id))?)
}

pub fn delete_inventory_photo(db: &Database, id: i64) -> Result<(), InventoryServiceError> {
    match db.with_conn(|conn| inventory::delete_photo(conn, id))? {
        true => Ok(()),
        false => Err(InventoryServiceError::PhotoNotFound),
    }
}

pub fn set_inventory_display_photo(
    db: &Database,
    inventory_item_id: i64,
    photo_id: Option<i64>,
) -> Result<InventoryItem, InventoryServiceError> {
    db.with_conn(|conn| inventory::set_display_photo(conn, inventory_item_id, photo_id))?;
    get_inventory_item(db, inventory_item_id)
}

fn ensure_product_and_allocate(
    conn: &rusqlite::Connection,
    product_id: i64,
) -> Result<String, DbError> {
    if products::get_product(conn, product_id)?.is_none() {
        return Err(DbError::Business("PRODUCT_NOT_FOUND".into()));
    }
    inventory::allocate_instance_number(conn, product_id)
}

fn map_db(err: DbError) -> InventoryServiceError {
    match err {
        DbError::Business(message) if message == "PRODUCT_NOT_FOUND" => {
            InventoryServiceError::ProductNotFound
        }
        other => InventoryServiceError::Db(other),
    }
}
