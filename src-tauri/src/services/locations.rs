use crate::db::{
    locations::{self, DeleteLocationOutcome, Location},
    Database, DbError,
};
use crate::validation::{validate_location_input, LocationInput, LocationValidationError};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum LocationServiceError {
    #[error("{0}")]
    Validation(#[from] LocationValidationError),
    #[error("Nie znaleziono lokalizacji")]
    NotFound,
    #[error("Lokalizacja „{0}” już istnieje")]
    DuplicateName(String),
    #[error("Nie można usunąć lokalizacji z lokalizacjami podrzędnymi")]
    HasChildren,
    #[error("{0}")]
    Db(#[from] DbError),
}

pub fn list_locations(db: &Database) -> Result<Vec<Location>, LocationServiceError> {
    Ok(db.with_conn(locations::list_locations)?)
}

pub fn create_location(
    db: &Database,
    input: LocationInput,
) -> Result<Location, LocationServiceError> {
    let validated = validate_location_input(&input)?;
    let insert = db.with_conn(|conn| locations::create_location(conn, &validated));
    let id = match insert {
        Ok(id) => id,
        Err(err) if is_unique(&err) => {
            return Err(LocationServiceError::DuplicateName(validated.name));
        }
        Err(err) => return Err(err.into()),
    };
    db.with_conn(|conn| locations::get_location(conn, id))?
        .ok_or(LocationServiceError::NotFound)
}

pub fn update_location(
    db: &Database,
    id: i64,
    input: LocationInput,
) -> Result<Location, LocationServiceError> {
    let validated = validate_location_input(&input)?;
    let updated = db.with_conn(|conn| locations::update_location(conn, id, &validated));
    match updated {
        Ok(true) => db
            .with_conn(|conn| locations::get_location(conn, id))?
            .ok_or(LocationServiceError::NotFound),
        Ok(false) => Err(LocationServiceError::NotFound),
        Err(err) if is_unique(&err) => Err(LocationServiceError::DuplicateName(validated.name)),
        Err(err) => Err(err.into()),
    }
}

pub fn delete_location(db: &Database, id: i64) -> Result<(), LocationServiceError> {
    match db.with_conn(|conn| locations::delete_location(conn, id))? {
        DeleteLocationOutcome::Deleted => Ok(()),
        DeleteLocationOutcome::NotFound => Err(LocationServiceError::NotFound),
        DeleteLocationOutcome::HasChildren => Err(LocationServiceError::HasChildren),
    }
}

pub fn move_item_location(
    db: &Database,
    inventory_item_id: i64,
    location_id: Option<i64>,
) -> Result<(), LocationServiceError> {
    Ok(db.with_conn(|conn| {
        locations::move_item_location(conn, inventory_item_id, location_id)
    })?)
}

fn is_unique(err: &DbError) -> bool {
    matches!(
        err,
        DbError::Sqlite(sqlite_err)
            if sqlite_err.sqlite_error_code() == Some(rusqlite::ErrorCode::ConstraintViolation)
    )
}
