use crate::commands::CommandError;
use crate::db::{locations::Location, Database};
use crate::services::locations;
use crate::validation::LocationInput;
use serde::Deserialize;
use tauri::State;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveItemLocationInput {
    pub inventory_item_id: i64,
    pub location_id: Option<i64>,
}

#[tauri::command]
pub fn list_locations(db: State<'_, Database>) -> Result<Vec<Location>, CommandError> {
    Ok(locations::list_locations(&db)?)
}

#[tauri::command]
pub fn create_location(
    db: State<'_, Database>,
    input: LocationInput,
) -> Result<Location, CommandError> {
    Ok(locations::create_location(&db, input)?)
}

#[tauri::command]
pub fn update_location(
    db: State<'_, Database>,
    id: i64,
    input: LocationInput,
) -> Result<Location, CommandError> {
    Ok(locations::update_location(&db, id, input)?)
}

#[tauri::command]
pub fn delete_location(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(locations::delete_location(&db, id)?)
}

#[tauri::command]
pub fn move_item_location(
    db: State<'_, Database>,
    input: MoveItemLocationInput,
) -> Result<(), CommandError> {
    Ok(locations::move_item_location(
        &db,
        input.inventory_item_id,
        input.location_id,
    )?)
}
