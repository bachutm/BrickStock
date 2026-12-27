use super::inventory;
use super::DbError;
use crate::validation::ValidatedLocation;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub parent_id: Option<i64>,
    pub parent_code: Option<String>,
    pub parent_name: Option<String>,
    pub notes: Option<String>,
    pub kind: String,
    pub item_count: i64,
    pub created_at: String,
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeleteLocationOutcome {
    Deleted,
    NotFound,
    HasChildren,
}

pub fn list_locations(conn: &Connection) -> Result<Vec<Location>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT l.id, l.code, l.name, l.parent_id, p.code, p.name, l.notes, l.created_at,
                COALESCE(l.kind, 'STOCK'),
                (SELECT COUNT(*) FROM inventory_items i WHERE i.location_id = l.id) AS item_count
         FROM locations l
         LEFT JOIN locations p ON p.id = l.parent_id
         ORDER BY l.code COLLATE NOCASE ASC, l.name COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], map_location)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn get_location(conn: &Connection, id: i64) -> Result<Option<Location>, DbError> {
    let location = conn
        .query_row(
            "SELECT l.id, l.code, l.name, l.parent_id, p.code, p.name, l.notes, l.created_at,
                    COALESCE(l.kind, 'STOCK'),
                    (SELECT COUNT(*) FROM inventory_items i WHERE i.location_id = l.id) AS item_count
             FROM locations l
             LEFT JOIN locations p ON p.id = l.parent_id
             WHERE l.id = ?1",
            [id],
            map_location,
        )
        .optional()?;
    Ok(location)
}

pub fn create_location(conn: &Connection, input: &ValidatedLocation) -> Result<i64, DbError> {
    if let Some(parent_id) = input.parent_id {
        ensure_location_exists(conn, parent_id)?;
    }
    if code_taken(conn, &input.code, None)? {
        return Err(DbError::Business("Numer magazynu jest już użyty".into()));
    }
    conn.execute(
        "INSERT INTO locations (code, name, parent_id, notes, kind) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![input.code, input.name, input.parent_id, input.notes, input.kind],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn update_location(
    conn: &Connection,
    id: i64,
    input: &ValidatedLocation,
) -> Result<bool, DbError> {
    if get_location(conn, id)?.is_none() {
        return Ok(false);
    }
    if let Some(parent_id) = input.parent_id {
        if parent_id == id {
            return Err(DbError::Business(
                "Lokalizacja nie może być swoim rodzicem".into(),
            ));
        }
        ensure_location_exists(conn, parent_id)?;
        if would_create_cycle(conn, id, parent_id)? {
            return Err(DbError::Business(
                "Nie można utworzyć cyklu w hierarchii lokalizacji".into(),
            ));
        }
    }
    if code_taken(conn, &input.code, Some(id))? {
        return Err(DbError::Business("Numer magazynu jest już użyty".into()));
    }
    let changed = conn.execute(
        "UPDATE locations SET code = ?1, name = ?2, parent_id = ?3, notes = ?4, kind = ?5 WHERE id = ?6",
        params![input.code, input.name, input.parent_id, input.notes, input.kind, id],
    )?;
    Ok(changed > 0)
}

pub fn delete_location(conn: &Connection, id: i64) -> Result<DeleteLocationOutcome, DbError> {
    if get_location(conn, id)?.is_none() {
        return Ok(DeleteLocationOutcome::NotFound);
    }
    let children: i64 = conn.query_row(
        "SELECT COUNT(*) FROM locations WHERE parent_id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if children > 0 {
        return Ok(DeleteLocationOutcome::HasChildren);
    }

    // Odpinamy egzemplarze (z historią), potem kasujemy magazyn.
    let tx = conn.unchecked_transaction()?;
    let mut stmt = tx.prepare(
        "SELECT id, status FROM inventory_items WHERE location_id = ?1",
    )?;
    let item_rows = stmt.query_map([id], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut item_ids = Vec::new();
    for row in item_rows {
        let (item_id, status) = row?;
        if status == "SOLD" {
            return Err(DbError::Business(
                "Nie można usunąć magazynu: są w nim sprzedane egzemplarze".into(),
            ));
        }
        item_ids.push(item_id);
    }
    drop(stmt);

    let today: String = tx.query_row("SELECT date('now')", [], |row| row.get(0))?;
    let mm = crate::db::allocate_doc_number_at(&tx, "MM", &today, Some(id))?;
    let note = format!("{mm} · Usunięcie magazynu — odpięcie lokalizacji");

    for item_id in item_ids {
        tx.execute(
            "UPDATE inventory_items SET location_id = NULL, updated_at = datetime('now')
             WHERE id = ?1",
            [item_id],
        )?;
        tx.execute(
            "INSERT INTO stock_movements (
                inventory_item_id, movement_type, from_location_id, to_location_id,
                to_status, note
             ) VALUES (?1, 'LOCATION_CHANGE', ?2, NULL, (
                SELECT status FROM inventory_items WHERE id = ?1
             ), ?3)",
            params![item_id, id, note.clone()],
        )?;
    }

    tx.execute("DELETE FROM locations WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(DeleteLocationOutcome::Deleted)
}

/// Zmiana lokalizacji egzemplarza + ruch LOCATION_CHANGE.
pub fn move_item_location(
    conn: &Connection,
    inventory_item_id: i64,
    to_location_id: Option<i64>,
) -> Result<(), DbError> {
    let tx = conn.unchecked_transaction()?;
    let item = inventory::get_item(&tx, inventory_item_id)?
        .ok_or_else(|| DbError::Business("Nie znaleziono egzemplarza".into()))?;

    if item.status == "SOLD" {
        return Err(DbError::Business(
            "Nie można zmieniać lokalizacji sprzedanego egzemplarza".into(),
        ));
    }

    let to_location_id = to_location_id.filter(|id| *id > 0);
    if item.location_id == to_location_id {
        return Ok(());
    }
    if let Some(location_id) = to_location_id {
        ensure_location_exists(&tx, location_id)?;
    }

    tx.execute(
        "UPDATE inventory_items
         SET location_id = ?1, updated_at = datetime('now')
         WHERE id = ?2",
        params![to_location_id, inventory_item_id],
    )?;

    let today: String = tx.query_row("SELECT date('now')", [], |row| row.get(0))?;
    let mm = crate::db::allocate_doc_number_at(&tx, "MM", &today, to_location_id.or(item.location_id))?;
    let path = match (&item.location_name, to_location_id) {
        (Some(from), Some(to_id)) => {
            let to_name: String = tx.query_row(
                &format!(
                    "SELECT {} FROM locations l WHERE l.id = ?1",
                    location_label_expr("l")
                ),
                [to_id],
                |row| row.get(0),
            )?;
            format!("{} → {}", from, to_name)
        }
        (Some(from), None) => format!("{} → (brak)", from),
        (None, Some(to_id)) => {
            let to_name: String = tx.query_row(
                &format!(
                    "SELECT {} FROM locations l WHERE l.id = ?1",
                    location_label_expr("l")
                ),
                [to_id],
                |row| row.get(0),
            )?;
            format!("(brak) → {}", to_name)
        }
        (None, None) => "bez zmiany".into(),
    };
    let note = format!("{mm} · {path}");

    tx.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type, from_location_id, to_location_id,
            from_status, to_status, note
         ) VALUES (?1, 'LOCATION_CHANGE', ?2, ?3, ?4, ?4, ?5)",
        params![
            inventory_item_id,
            item.location_id,
            to_location_id,
            item.status,
            note
        ],
    )?;

    tx.commit()?;
    Ok(())
}

pub(crate) fn location_label_expr(alias: &str) -> String {
    format!(
        "CASE WHEN TRIM(COALESCE({alias}.code, '')) = '' THEN {alias}.name ELSE {alias}.code || ' · ' || {alias}.name END"
    )
}

fn code_taken(conn: &Connection, code: &str, except_id: Option<i64>) -> Result<bool, DbError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM locations WHERE code = ?1 COLLATE NOCASE AND id != ?2",
        params![code, except_id.unwrap_or(0)],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

fn ensure_location_exists(conn: &Connection, id: i64) -> Result<(), DbError> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM locations WHERE id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(DbError::Business("Nie znaleziono lokalizacji nadrzędnej".into()));
    }
    Ok(())
}

fn would_create_cycle(conn: &Connection, location_id: i64, new_parent_id: i64) -> Result<bool, DbError> {
    let mut current = Some(new_parent_id);
    while let Some(id) = current {
        if id == location_id {
            return Ok(true);
        }
        current = conn
            .query_row(
                "SELECT parent_id FROM locations WHERE id = ?1",
                [id],
                |row| row.get::<_, Option<i64>>(0),
            )
            .optional()?
            .flatten();
    }
    Ok(false)
}

fn map_location(row: &rusqlite::Row<'_>) -> rusqlite::Result<Location> {
    Ok(Location {
        id: row.get(0)?,
        code: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
        name: row.get(2)?,
        parent_id: row.get(3)?,
        parent_code: row.get(4)?,
        parent_name: row.get(5)?,
        notes: row.get(6)?,
        created_at: row.get(7)?,
        kind: row.get(8)?,
        item_count: row.get(9)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::inventory::{allocate_instance_number, insert_item};
    use crate::db::products::insert_product;
    use crate::db::Database;
    use crate::validation::{
        validate_inventory_create, validate_location_input, validate_product_input,
        InventoryCreateInput, LocationInput, ProductInput,
    };

    #[test]
    fn create_move_and_history() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let shelf = create_location(
                conn,
                &validate_location_input(&LocationInput {
                    code: "1".into(),
                    name: "Regał A".into(),
                    parent_id: None,
                    notes: None,
                    kind: None,
                })
                .unwrap(),
            )?;
            let box_id = create_location(
                conn,
                &validate_location_input(&LocationInput {
                    code: "2".into(),
                    name: "Pudełko 001".into(),
                    parent_id: Some(shelf),
                    notes: None,
                    kind: None,
                })
                .unwrap(),
            )?;

            let product_id = insert_product(
                conn,
                &validate_product_input(&ProductInput {
                    sku: "75301".into(),
                    name: "X-Wing".into(),
                    product_type: "SET".into(),
                    series: None,
                    release_year: None,
                    piece_count: None,
                    image_path: None,
                    description: None,
                    notes: None,
                    wanted: false,
                    wanted_price_grosze: None,
                    wanted_qty: None,
                })
                .unwrap(),
            )?;
            let number = allocate_instance_number(conn, product_id)?;
            let item_id = insert_item(
                conn,
                &validate_inventory_create(&InventoryCreateInput {
                    product_id,
                    purchase_price_grosze: 1000,
                    purchase_date: None,
                    purchase_source: None,
                    condition_label: None,
                    market_value_grosze: 1000,
                    location_id: None,
                    status: Some("IN_STOCK".into()),
                    notes: None,
                })
                .unwrap(),
                &number,
            )?;

            move_item_location(conn, item_id, Some(box_id))?;
            let item = inventory::get_item(conn, item_id)?.unwrap();
            assert_eq!(item.location_id, Some(box_id));
            assert_eq!(item.location_name.as_deref(), Some("2 · Pudełko 001"));

            let moves: i64 = conn.query_row(
                "SELECT COUNT(*) FROM stock_movements WHERE movement_type = 'LOCATION_CHANGE'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(moves, 1);

            assert_eq!(
                delete_location(conn, box_id)?,
                DeleteLocationOutcome::Deleted
            );
            let item = inventory::get_item(conn, item_id)?.unwrap();
            assert_eq!(item.location_id, None);
            Ok(())
        })
        .unwrap();
    }
}
