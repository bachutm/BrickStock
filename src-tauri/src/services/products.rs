use crate::db::{
    product_types::{self, CustomProductType},
    products::{self, DeleteOutcome, Product, ProductListQuery},
    Database, DbError,
};
use crate::validation::{validate_product_input, ProductInput, ValidatedProduct, ValidationError};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum ProductServiceError {
    #[error("{0}")]
    Validation(#[from] ValidationError),
    #[error("Nie znaleziono produktu")]
    NotFound,
    #[error("SKU „{0}” już istnieje")]
    DuplicateSku(String),
    #[error("Nie można usunąć produktu z powiązanymi egzemplarzami")]
    HasInventory,
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn product_count(db: &Database) -> Result<i64, ProductServiceError> {
    Ok(db.with_conn(products::count_products)?)
}

pub fn list_products(
    db: &Database,
    query: Option<String>,
    product_type: Option<String>,
    sort_by: Option<String>,
    sort_dir: Option<String>,
) -> Result<Vec<Product>, ProductServiceError> {
    let list_query = ProductListQuery {
        query,
        product_type,
        sort_by: sort_by.unwrap_or_else(|| "sku".into()),
        sort_dir: sort_dir.unwrap_or_else(|| "asc".into()),
    };
    Ok(db.with_conn(|conn| products::list_products(conn, &list_query))?)
}

pub fn list_wishlist(db: &Database) -> Result<Vec<Product>, ProductServiceError> {
    Ok(db.with_conn(products::list_wishlist)?)
}

pub fn mark_wanted(
    db: &Database,
    id: i64,
    wanted: bool,
    wanted_price_grosze: Option<i64>,
) -> Result<Product, ProductServiceError> {
    let updated = db.with_conn(|conn| products::mark_wanted(conn, id, wanted, wanted_price_grosze))?;
    if !updated {
        return Err(ProductServiceError::NotFound);
    }
    get_product(db, id)
}

pub fn get_product(db: &Database, id: i64) -> Result<Product, ProductServiceError> {
    db.with_conn(|conn| products::get_product(conn, id))?
        .ok_or(ProductServiceError::NotFound)
}

fn resolve_validated(
    db: &Database,
    input: ProductInput,
) -> Result<ValidatedProduct, ProductServiceError> {
    let mut validated = validate_product_input(&input)?;
    validated.product_type =
        db.with_conn(|conn| product_types::normalize_product_type(conn, &validated.product_type))?;
    Ok(validated)
}

pub fn create_product(db: &Database, input: ProductInput) -> Result<Product, ProductServiceError> {
    let validated = resolve_validated(db, input)?;
    let insert = db.with_conn(|conn| products::insert_product(conn, &validated));
    let id = match insert {
        Ok(id) => id,
        Err(err) if is_unique_violation(&err) => {
            return Err(ProductServiceError::DuplicateSku(validated.sku));
        }
        Err(err) => return Err(err.into()),
    };
    get_product(db, id)
}

pub fn update_product(
    db: &Database,
    id: i64,
    input: ProductInput,
) -> Result<Product, ProductServiceError> {
    let validated = resolve_validated(db, input)?;
    let updated = db.with_conn(|conn| products::update_product(conn, id, &validated));
    match updated {
        Ok(true) => get_product(db, id),
        Ok(false) => Err(ProductServiceError::NotFound),
        Err(err) if is_unique_violation(&err) => {
            Err(ProductServiceError::DuplicateSku(validated.sku))
        }
        Err(err) => Err(err.into()),
    }
}

pub fn list_custom_product_types(
    db: &Database,
) -> Result<Vec<CustomProductType>, ProductServiceError> {
    Ok(db.with_conn(product_types::list_custom)?)
}

pub fn create_custom_product_type(
    db: &Database,
    name: String,
) -> Result<CustomProductType, ProductServiceError> {
    Ok(db.with_conn(|conn| product_types::create_custom(conn, &name))?)
}

pub fn delete_custom_product_type(db: &Database, id: i64) -> Result<(), ProductServiceError> {
    Ok(db.with_conn(|conn| product_types::delete_custom(conn, id))?)
}

pub fn delete_product(db: &Database, id: i64) -> Result<(), ProductServiceError> {
    match db.with_conn(|conn| products::delete_product(conn, id))? {
        DeleteOutcome::Deleted => Ok(()),
        DeleteOutcome::NotFound => Err(ProductServiceError::NotFound),
        DeleteOutcome::HasInventory => Err(ProductServiceError::HasInventory),
    }
}

fn is_unique_violation(err: &DbError) -> bool {
    matches!(
        err,
        DbError::Sqlite(sqlite_err)
            if sqlite_err.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation)
    )
}
