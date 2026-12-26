use super::inventory::{self, allocate_instance_number};
use super::products::{self, get_product_by_sku};
use super::DbError;
use crate::validation::{validate_product_input, ProductInput, ValidatedInventoryCreate};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StocktakeSummary {
    pub id: i64,
    pub name: String,
    pub status: String,
    pub location_id: Option<i64>,
    pub product_type: Option<String>,
    pub sku: Option<String>,
    pub started_at: String,
    pub doc_number: Option<String>,
    pub unchecked: i64,
    pub found: i64,
    pub missing: i64,
    pub surplus: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StocktakeCount {
    pub product_id: i64,
    pub sku: String,
    pub name: String,
    pub expected_qty: i64,
    pub counted_qty: Option<i64>,
    pub expected_value_grosze: i64,
    pub counted_value_grosze: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StocktakeLine {
    pub id: i64,
    pub inventory_item_id: Option<i64>,
    pub instance_number: Option<String>,
    pub product_sku: Option<String>,
    pub product_name: Option<String>,
    pub previous_status: Option<String>,
    pub found_state: String,
    pub note: Option<String>,
    pub surplus_sku: Option<String>,
    pub surplus_name: Option<String>,
    pub surplus_price_grosze: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StocktakeDetail {
    pub summary: StocktakeSummary,
    pub lines: Vec<StocktakeLine>,
    pub counts: Vec<StocktakeCount>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewStocktake {
    pub name: String,
    pub location_id: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SurplusInput {
    pub stocktake_id: i64,
    pub sku: String,
    pub name: String,
    pub product_type: Option<String>,
    pub price_grosze: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CountLine {
    pub product_id: i64,
    pub counted_qty: i64,
}

pub fn list_stocktakes(conn: &Connection) -> Result<Vec<StocktakeSummary>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.name, s.status, s.location_id, s.product_type, s.sku, s.started_at,
                s.doc_number,
                SUM(CASE WHEN l.found_state = 'unchecked' THEN 1 ELSE 0 END),
                SUM(CASE WHEN l.found_state = 'found' THEN 1 ELSE 0 END),
                SUM(CASE WHEN l.found_state = 'missing' THEN 1 ELSE 0 END),
                SUM(CASE WHEN l.found_state = 'surplus' THEN 1 ELSE 0 END)
         FROM stocktakes s
         LEFT JOIN stocktake_lines l ON l.stocktake_id = s.id
         WHERE s.status != 'cancelled'
         GROUP BY s.id
         ORDER BY s.id DESC",
    )?;
    let rows = stmt
        .query_map([], map_summary)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_stocktake(conn: &Connection, id: i64) -> Result<StocktakeDetail, DbError> {
    let summary = conn
        .query_row(
            "SELECT s.id, s.name, s.status, s.location_id, s.product_type, s.sku, s.started_at,
                    s.doc_number,
                    SUM(CASE WHEN l.found_state = 'unchecked' THEN 1 ELSE 0 END),
                    SUM(CASE WHEN l.found_state = 'found' THEN 1 ELSE 0 END),
                    SUM(CASE WHEN l.found_state = 'missing' THEN 1 ELSE 0 END),
                    SUM(CASE WHEN l.found_state = 'surplus' THEN 1 ELSE 0 END)
             FROM stocktakes s
             LEFT JOIN stocktake_lines l ON l.stocktake_id = s.id
             WHERE s.id = ?1
             GROUP BY s.id",
            [id],
            map_summary,
        )
        .optional()?
        .ok_or_else(|| DbError::Business("Nie ma takiej inwentaryzacji".into()))?;
    let mut stmt = conn.prepare(
        "SELECT l.id, l.inventory_item_id,
                COALESCE(i.instance_number, l.previous_instance_number), p.sku, p.name,
                l.previous_status, l.found_state, l.note, l.surplus_sku, l.surplus_name,
                l.surplus_price_grosze
         FROM stocktake_lines l
         LEFT JOIN inventory_items i ON i.id = l.inventory_item_id
         LEFT JOIN products p ON p.id = i.product_id
         WHERE l.stocktake_id = ?1
         ORDER BY l.found_state = 'unchecked' DESC,
                  COALESCE(i.instance_number, l.previous_instance_number, l.surplus_sku)",
    )?;
    let lines = stmt
        .query_map([id], |row| {
            Ok(StocktakeLine {
                id: row.get(0)?,
                inventory_item_id: row.get(1)?,
                instance_number: row.get(2)?,
                product_sku: row.get(3)?,
                product_name: row.get(4)?,
                previous_status: row.get(5)?,
                found_state: row.get(6)?,
                note: row.get(7)?,
                surplus_sku: row.get(8)?,
                surplus_name: row.get(9)?,
                surplus_price_grosze: row.get(10)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut count_stmt = conn.prepare(
        "SELECT c.product_id, p.sku, p.name, c.expected_qty, c.counted_qty,
                c.expected_value_grosze, c.counted_value_grosze
         FROM stocktake_counts c
         JOIN products p ON p.id = c.product_id
         WHERE c.stocktake_id = ?1
         ORDER BY p.sku COLLATE NOCASE",
    )?;
    let counts = count_stmt
        .query_map([id], |row| {
            Ok(StocktakeCount {
                product_id: row.get(0)?,
                sku: row.get(1)?,
                name: row.get(2)?,
                expected_qty: row.get(3)?,
                counted_qty: row.get(4)?,
                expected_value_grosze: row.get(5)?,
                counted_value_grosze: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(StocktakeDetail {
        summary,
        lines,
        counts,
    })
}

pub fn create_stocktake(conn: &Connection, input: &NewStocktake) -> Result<StocktakeDetail, DbError> {
    let location_id = input
        .location_id
        .filter(|id| *id > 0)
        .ok_or_else(|| DbError::Business("Wybierz magazyn".into()))?;
    let warehouse: Option<(String, String)> = conn
        .query_row(
            "SELECT COALESCE(NULLIF(TRIM(code), ''), CAST(id AS TEXT)), name FROM locations WHERE id = ?1",
            [location_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((code, warehouse_name)) = warehouse else {
        return Err(DbError::Business("Nie ma takiego magazynu".into()));
    };
    let name = {
        let trimmed = input.name.trim();
        if trimmed.is_empty() {
            warehouse_name
        } else {
            trimmed.to_string()
        }
    };
    let tx = conn.unchecked_transaction()?;
    let open_here: i64 = tx.query_row(
        "SELECT COUNT(*) FROM stocktakes WHERE status = 'open' AND location_id = ?1",
        [location_id],
        |row| row.get(0),
    )?;
    if open_here > 0 {
        return Err(DbError::Business(
            "Ten magazyn ma już otwartą inwentaryzację".into(),
        ));
    }
    let mut stmt = tx.prepare(
        "SELECT i.product_id, COUNT(*), COALESCE(SUM(i.purchase_price_grosze), 0)
         FROM inventory_items i
         WHERE i.location_id = ?1 AND i.status IN ('IN_STOCK', 'RESERVED')
         GROUP BY i.product_id
         ORDER BY i.product_id",
    )?;
    let groups = stmt
        .query_map([location_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);
    if groups.is_empty() {
        return Err(DbError::Business("W tym magazynie nie ma sztuk na stanie".into()));
    }
    tx.execute(
        "INSERT INTO stocktakes (name, status, location_id) VALUES (?1, 'open', ?2)",
        params![format!("{name} · {code}"), location_id],
    )?;
    let stocktake_id = tx.last_insert_rowid();
    for (product_id, expected, expected_value) in groups {
        tx.execute(
            "INSERT INTO stocktake_counts (
                stocktake_id, product_id, expected_qty, expected_value_grosze
             ) VALUES (?1, ?2, ?3, ?4)",
            params![stocktake_id, product_id, expected, expected_value],
        )?;
    }
    tx.execute(
        "INSERT INTO stocktake_lines (stocktake_id, inventory_item_id, found_state, previous_status)
         SELECT ?1, i.id, 'unchecked', i.status
         FROM inventory_items i
         WHERE i.location_id = ?2 AND i.status IN ('IN_STOCK', 'RESERVED')",
        params![stocktake_id, location_id],
    )?;
    tx.commit()?;
    get_stocktake(conn, stocktake_id)
}

pub fn set_stocktake_counts(
    conn: &Connection,
    stocktake_id: i64,
    counts: &[CountLine],
) -> Result<StocktakeDetail, DbError> {
    require_open(conn, stocktake_id)?;
    let location_id: i64 = conn.query_row(
        "SELECT location_id FROM stocktakes WHERE id = ?1",
        [stocktake_id],
        |row| row.get(0),
    )?;
    let tx = conn.unchecked_transaction()?;
    for line in counts {
        if line.counted_qty < 0 {
            return Err(DbError::Business("Ilość nie może być ujemna".into()));
        }
        let expected: i64 = tx
            .query_row(
                "SELECT expected_qty FROM stocktake_counts
                 WHERE stocktake_id = ?1 AND product_id = ?2",
                params![stocktake_id, line.product_id],
                |row| row.get(0),
            )
            .optional()?
            .ok_or_else(|| DbError::Business("Tego produktu nie ma w tej inwentaryzacji".into()))?;
        let counted_value = counted_value_grosze(
            &tx,
            location_id,
            line.product_id,
            expected,
            line.counted_qty,
        )?;
        tx.execute(
            "UPDATE stocktake_counts
             SET counted_qty = ?1, counted_value_grosze = ?2
             WHERE stocktake_id = ?3 AND product_id = ?4",
            params![line.counted_qty, counted_value, stocktake_id, line.product_id],
        )?;
    }
    tx.commit()?;
    get_stocktake(conn, stocktake_id)
}

pub fn mark_line(
    conn: &Connection,
    stocktake_id: i64,
    code: &str,
    found_state: &str,
) -> Result<StocktakeDetail, DbError> {
    if found_state != "found" && found_state != "missing" && found_state != "unchecked" {
        return Err(DbError::Business("Stan linii: znaleziono albo brak".into()));
    }
    let code = code.trim();
    if code.is_empty() {
        return Err(DbError::Business("Podaj numer egzemplarza albo SKU".into()));
    }
    require_open(conn, stocktake_id)?;
    let changed = conn.execute(
        "UPDATE stocktake_lines
         SET found_state = ?1
         WHERE stocktake_id = ?2
           AND inventory_item_id = (
             SELECT i.id FROM inventory_items i
             JOIN products p ON p.id = i.product_id
             JOIN stocktake_lines l ON l.inventory_item_id = i.id AND l.stocktake_id = ?2
             WHERE i.instance_number = ?3 COLLATE NOCASE OR p.sku = ?3 COLLATE NOCASE
             ORDER BY l.found_state = 'unchecked' DESC, i.id
             LIMIT 1
           )",
        params![found_state, stocktake_id, code],
    )?;
    if changed == 0 {
        return Err(DbError::Business("Tej sztuki nie ma w tej inwentaryzacji".into()));
    }
    get_stocktake(conn, stocktake_id)
}

pub fn add_surplus(conn: &Connection, input: &SurplusInput) -> Result<StocktakeDetail, DbError> {
    require_open(conn, input.stocktake_id)?;
    let sku = input.sku.trim();
    let name = input.name.trim();
    if sku.is_empty() || name.is_empty() {
        return Err(DbError::Business("Nadmiar wymaga SKU i nazwy".into()));
    }
    if input.price_grosze < 0 {
        return Err(DbError::Business("Cena nadmiaru nie może być ujemna".into()));
    }
    conn.execute(
        "INSERT INTO stocktake_lines (
            stocktake_id, found_state, surplus_sku, surplus_name, surplus_type, surplus_price_grosze
         ) VALUES (?1, 'surplus', ?2, ?3, ?4, ?5)",
        params![
            input.stocktake_id,
            sku,
            name,
            input.product_type.as_deref().unwrap_or("SET"),
            input.price_grosze,
        ],
    )?;
    get_stocktake(conn, input.stocktake_id)
}

pub fn approve_stocktake(conn: &Connection, id: i64) -> Result<StocktakeDetail, DbError> {
    let count_rows: i64 = conn.query_row(
        "SELECT COUNT(*) FROM stocktake_counts WHERE stocktake_id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if count_rows > 0 {
        return approve_quantity_stocktake(conn, id);
    }
    let tx = conn.unchecked_transaction()?;
    require_open(&tx, id)?;
    let mut stmt = tx.prepare(
        "SELECT id, inventory_item_id, found_state, previous_status,
                surplus_sku, surplus_name, surplus_type, surplus_price_grosze
         FROM stocktake_lines WHERE stocktake_id = ?1",
    )?;
    let lines = stmt
        .query_map([id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<i64>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, Option<i64>>(7)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);
    let location_id: Option<i64> =
        tx.query_row("SELECT location_id FROM stocktakes WHERE id = ?1", [id], |row| {
            row.get(0)
        })?;
    for (line_id, item_id, state, previous, sku, name, kind, price) in lines {
        if state == "missing" {
            let item_id = item_id.ok_or_else(|| DbError::Business("Brak bez sztuki".into()))?;
            strip_missing_number(&tx, id, item_id)?;
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, from_status, to_status,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'ADJUSTMENT', ?2, 'MISSING', 'stocktake', ?3, ?4)",
                params![item_id, previous.unwrap_or_else(|| "IN_STOCK".into()), id, format!("inwentaryzacja {id}")],
            )?;
        } else if state == "surplus" {
            let created = insert_surplus(
                &tx,
                sku.as_deref().unwrap_or(""),
                name.as_deref().unwrap_or(""),
                kind.as_deref().unwrap_or("SET"),
                price.unwrap_or(0),
                location_id,
            )?;
            tx.execute(
                "UPDATE stocktake_lines SET inventory_item_id = ?1 WHERE id = ?2",
                params![created, line_id],
            )?;
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, to_status, to_location_id,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'ADJUSTMENT', 'IN_STOCK', ?2, 'stocktake', ?3, ?4)",
                params![created, location_id, id, format!("nadmiar inwentaryzacji {id}")],
            )?;
        }
    }
    tx.execute(
        "UPDATE stocktakes SET status = 'approved', approved_at = datetime('now'), closed_at = datetime('now') WHERE id = ?1",
        [id],
    )?;
    tx.commit()?;
    get_stocktake(conn, id)
}

fn strip_missing_number(
    tx: &rusqlite::Transaction<'_>,
    stocktake_id: i64,
    item_id: i64,
) -> Result<(), DbError> {
    let number: Option<String> = tx.query_row(
        "SELECT instance_number FROM inventory_items WHERE id = ?1",
        [item_id],
        |row| row.get(0),
    )?;
    tx.execute(
        "UPDATE stocktake_lines
         SET previous_instance_number = COALESCE(previous_instance_number, ?1)
         WHERE stocktake_id = ?2 AND inventory_item_id = ?3",
        params![number, stocktake_id, item_id],
    )?;
    tx.execute(
        "UPDATE inventory_items
         SET status = 'MISSING', instance_number = NULL, updated_at = datetime('now')
         WHERE id = ?1",
        [item_id],
    )?;
    Ok(())
}

fn restore_instance_number(
    tx: &rusqlite::Transaction<'_>,
    item_id: i64,
    previous_number: Option<String>,
) -> Result<(), DbError> {
    let Some(number) = previous_number.filter(|value| !value.is_empty()) else {
        return Ok(());
    };
    let taken: i64 = tx.query_row(
        "SELECT COUNT(*) FROM inventory_items
         WHERE instance_number = ?1 COLLATE NOCASE AND id != ?2",
        params![number, item_id],
        |row| row.get(0),
    )?;
    let next = if taken == 0 {
        number
    } else {
        let product_id: i64 = tx.query_row(
            "SELECT product_id FROM inventory_items WHERE id = ?1",
            [item_id],
            |row| row.get(0),
        )?;
        allocate_instance_number(tx, product_id)?
    };
    tx.execute(
        "UPDATE inventory_items SET instance_number = ?1, updated_at = datetime('now') WHERE id = ?2",
        params![next, item_id],
    )?;
    Ok(())
}

pub fn cancel_stocktake(conn: &Connection, id: i64) -> Result<StocktakeDetail, DbError> {
    require_open(conn, id)?;
    conn.execute(
        "UPDATE stocktakes SET status = 'cancelled', closed_at = datetime('now') WHERE id = ?1",
        [id],
    )?;
    get_stocktake(conn, id)
}

pub fn undo_stocktake(conn: &Connection, id: i64) -> Result<StocktakeDetail, DbError> {
    let tx = conn.unchecked_transaction()?;
    let status: Option<String> = tx
        .query_row("SELECT status FROM stocktakes WHERE id = ?1", [id], |row| row.get(0))
        .optional()?;
    if status.as_deref() != Some("approved") {
        return Err(DbError::Business(
            "Cofnąć można tylko zatwierdzoną inwentaryzację".into(),
        ));
    }
    let mut stmt = tx.prepare(
        "SELECT inventory_item_id, found_state, previous_status, previous_instance_number
         FROM stocktake_lines WHERE stocktake_id = ?1",
    )?;
    let lines = stmt
        .query_map([id], |row| {
            Ok((
                row.get::<_, Option<i64>>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);
    for (item_id, state, previous, previous_number) in lines {
        let Some(item_id) = item_id else { continue };
        if state == "missing" {
            let back = previous.unwrap_or_else(|| "IN_STOCK".into());
            tx.execute(
                "UPDATE inventory_items SET status = ?1, updated_at = datetime('now') WHERE id = ?2",
                params![back, item_id],
            )?;
            restore_instance_number(&tx, item_id, previous_number)?;
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, from_status, to_status,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'ADJUSTMENT', 'MISSING', ?2, 'stocktake', ?3, ?4)",
                params![item_id, back, id, format!("cofnięcie inwentaryzacji {id}")],
            )?;
        } else if state == "surplus" {
            strip_missing_number(&tx, id, item_id)?;
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, from_status, to_status,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'ADJUSTMENT', 'IN_STOCK', 'MISSING', 'stocktake', ?2, ?3)",
                params![item_id, id, format!("cofnięcie nadmiaru {id}")],
            )?;
        }
    }
    tx.execute(
        "UPDATE stocktakes SET status = 'cancelled', closed_at = datetime('now') WHERE id = ?1",
        [id],
    )?;
    tx.commit()?;
    get_stocktake(conn, id)
}

fn approve_quantity_stocktake(conn: &Connection, id: i64) -> Result<StocktakeDetail, DbError> {
    let tx = conn.unchecked_transaction()?;
    require_open(&tx, id)?;
    let location_id: i64 = tx.query_row(
        "SELECT location_id FROM stocktakes WHERE id = ?1",
        [id],
        |row| row.get(0),
    )?;
    tx.execute(
        "UPDATE stocktake_counts SET counted_qty = 0
         WHERE stocktake_id = ?1 AND counted_qty IS NULL",
        [id],
    )?;
    let mut value_stmt = tx.prepare(
        "SELECT product_id, expected_qty, counted_qty FROM stocktake_counts WHERE stocktake_id = ?1",
    )?;
    let value_rows = value_stmt
        .query_map([id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(value_stmt);
    for (product_id, expected, counted) in &value_rows {
        let value = counted_value_grosze(&tx, location_id, *product_id, *expected, *counted)?;
        tx.execute(
            "UPDATE stocktake_counts SET counted_value_grosze = ?1
             WHERE stocktake_id = ?2 AND product_id = ?3",
            params![value, id, product_id],
        )?;
    }
    let mut stmt = tx.prepare(
        "SELECT c.product_id, c.expected_qty, c.counted_qty, p.sku, p.name, p.product_type
         FROM stocktake_counts c
         JOIN products p ON p.id = c.product_id
         WHERE c.stocktake_id = ?1",
    )?;
    let rows = stmt
        .query_map([id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);
    let marked: i64 = tx.query_row(
        "SELECT COUNT(*) FROM stocktake_lines
         WHERE stocktake_id = ?1 AND inventory_item_id IS NOT NULL
           AND found_state IN ('found', 'missing')",
        [id],
        |row| row.get(0),
    )?;
    for (product_id, expected, counted, sku, name, kind) in rows {
        let mut missing_ids: Vec<(i64, String)> = Vec::new();
        let mut surplus_n = 0;
        if marked > 0 {
            tx.execute(
                "UPDATE stocktake_lines
                 SET found_state = 'missing'
                 WHERE stocktake_id = ?1 AND found_state = 'unchecked'
                   AND inventory_item_id IN (
                     SELECT id FROM inventory_items WHERE product_id = ?2
                   )",
                params![id, product_id],
            )?;
            let mut miss_stmt = tx.prepare(
                "SELECT l.inventory_item_id, COALESCE(l.previous_status, i.status)
                 FROM stocktake_lines l
                 JOIN inventory_items i ON i.id = l.inventory_item_id
                 WHERE l.stocktake_id = ?1 AND i.product_id = ?2 AND l.found_state = 'missing'",
            )?;
            missing_ids = miss_stmt
                .query_map(params![id, product_id], |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            drop(miss_stmt);
            let found: i64 = tx.query_row(
                "SELECT COUNT(*) FROM stocktake_lines l
                 JOIN inventory_items i ON i.id = l.inventory_item_id
                 WHERE l.stocktake_id = ?1 AND i.product_id = ?2 AND l.found_state = 'found'",
                params![id, product_id],
                |row| row.get(0),
            )?;
            if counted < found {
                return Err(DbError::Business(
                    "Policzono mniej niż zaznaczone egzemplarze".into(),
                ));
            }
            surplus_n = counted - found;
        } else if counted < expected {
            let need = expected - counted;
            let mut item_stmt = tx.prepare(
                "SELECT id, status FROM inventory_items
                 WHERE product_id = ?1 AND location_id = ?2 AND status IN ('IN_STOCK', 'RESERVED')
                 ORDER BY CASE status WHEN 'IN_STOCK' THEN 0 ELSE 1 END, id",
            )?;
            missing_ids = item_stmt
                .query_map(params![product_id, location_id], |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?
                .into_iter()
                .take(need as usize)
                .collect();
            drop(item_stmt);
            if (missing_ids.len() as i64) < need {
                return Err(DbError::Business(
                    "Stan zmienił się od rozpoczęcia inwentaryzacji".into(),
                ));
            }
        } else if counted > expected {
            surplus_n = counted - expected;
        }
        for (item_id, previous) in missing_ids {
            if marked == 0 {
                tx.execute(
                    "INSERT INTO stocktake_lines (
                        stocktake_id, inventory_item_id, found_state, previous_status
                     ) VALUES (?1, ?2, 'missing', ?3)",
                    params![id, item_id, previous],
                )?;
            }
            strip_missing_number(&tx, id, item_id)?;
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, from_status, to_status,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'ADJUSTMENT', ?2, 'MISSING', 'stocktake', ?3, ?4)",
                params![item_id, previous, id, format!("inwentaryzacja {id}")],
            )?;
        }
        if surplus_n > 0 {
            let unit: i64 = tx.query_row(
                "SELECT CASE WHEN expected_qty > 0 THEN expected_value_grosze / expected_qty ELSE 0 END
                 FROM stocktake_counts WHERE stocktake_id = ?1 AND product_id = ?2",
                params![id, product_id],
                |row| row.get(0),
            )?;
            for _ in 0..surplus_n {
                let created = insert_surplus(&tx, &sku, &name, &kind, unit, Some(location_id))?;
                tx.execute(
                    "INSERT INTO stocktake_lines (
                        stocktake_id, inventory_item_id, found_state, surplus_sku, surplus_name, surplus_type, surplus_price_grosze
                     ) VALUES (?1, ?2, 'surplus', ?3, ?4, ?5, ?6)",
                    params![id, created, sku, name, kind, unit],
                )?;
                tx.execute(
                    "INSERT INTO stock_movements (
                        inventory_item_id, movement_type, to_status, to_location_id,
                        reference_type, reference_id, note
                     ) VALUES (?1, 'ADJUSTMENT', 'IN_STOCK', ?2, 'stocktake', ?3, ?4)",
                    params![created, location_id, id, format!("nadmiar inwentaryzacji {id}")],
                )?;
            }
        }
    }
    let code: String = tx.query_row(
        "SELECT COALESCE(NULLIF(TRIM(code), ''), CAST(id AS TEXT)) FROM locations WHERE id = ?1",
        [location_id],
        |row| row.get(0),
    )?;
    let allocated = crate::db::allocate_doc_number(&tx, "INW", &crate::db::today_iso())?;
    let number = allocated
        .strip_prefix("INW ")
        .and_then(|rest| rest.split_once('/'))
        .map(|(n, year)| format!("INW {n}/{code}/{year}"))
        .unwrap_or(allocated);
    tx.execute(
        "UPDATE stocktakes
         SET status = 'approved', doc_number = ?1, approved_at = datetime('now'), closed_at = datetime('now')
         WHERE id = ?2",
        params![number, id],
    )?;
    tx.commit()?;
    get_stocktake(conn, id)
}

fn counted_value_grosze(
    conn: &Connection,
    location_id: i64,
    product_id: i64,
    expected: i64,
    counted: i64,
) -> Result<i64, DbError> {
    if counted <= 0 {
        return Ok(0);
    }
    let mut stmt = conn.prepare(
        "SELECT purchase_price_grosze FROM inventory_items
         WHERE product_id = ?1 AND location_id = ?2 AND status IN ('IN_STOCK', 'RESERVED')
         ORDER BY CASE status WHEN 'IN_STOCK' THEN 0 ELSE 1 END, id",
    )?;
    let prices = stmt
        .query_map(params![product_id, location_id], |row| row.get::<_, i64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    let sum: i64 = prices.iter().sum();
    if counted >= expected {
        let extra = counted - expected;
        let unit = if expected > 0 { sum / expected } else { 0 };
        return Ok(sum + unit * extra);
    }
    let missing = (expected - counted) as usize;
    Ok(prices.into_iter().skip(missing).sum())
}

fn require_open(conn: &Connection, id: i64) -> Result<(), DbError> {
    let status: Option<String> = conn
        .query_row("SELECT status FROM stocktakes WHERE id = ?1", [id], |row| row.get(0))
        .optional()?;
    match status.as_deref() {
        Some("open") => Ok(()),
        Some(_) => Err(DbError::Business("Ta inwentaryzacja jest już zamknięta".into())),
        None => Err(DbError::Business("Nie ma takiej inwentaryzacji".into())),
    }
}

fn insert_surplus(
    conn: &Connection,
    sku: &str,
    name: &str,
    product_type: &str,
    price: i64,
    location_id: Option<i64>,
) -> Result<i64, DbError> {
    let product_id = if let Some(existing) = get_product_by_sku(conn, sku)? {
        existing.id
    } else {
        let mut validated = validate_product_input(&ProductInput {
            sku: sku.to_string(),
            name: name.to_string(),
            product_type: product_type.to_string(),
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
        .map_err(|err| DbError::Business(err.to_string()))?;
        validated.product_type =
            crate::db::product_types::normalize_product_type(conn, &validated.product_type)?;
        products::insert_product(conn, &validated)?
    };
    let number = allocate_instance_number(conn, product_id)?;
    inventory::insert_item(
        conn,
        &ValidatedInventoryCreate {
            product_id,
            purchase_price_grosze: price,
            purchase_date: None,
            purchase_source: Some("inwentaryzacja".into()),
            condition_label: None,
            market_value_grosze: 0,
            location_id,
            status: "IN_STOCK".into(),
            notes: Some("nadmiar inwentaryzacji".into()),
            allocated_extra_grosze: 0,
        },
        &number,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::receipts::{create_receipt, ReceiptInput};
    use crate::db::Database;

    fn seed(conn: &Connection) -> i64 {
        conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])
            .unwrap();
        let location_id: i64 = conn
            .query_row("SELECT id FROM locations", [], |row| row.get(0))
            .unwrap();
        create_receipt(
            conn,
            &ReceiptInput {
                product_id: None,
                sku: Some("75301".into()),
                name: Some("X-Wing".into()),
                product_type: Some("SET".into()),
                series: None,
                release_year: None,
                piece_count: None,
                quantity: 1,
                unit_cost_grosze: 1000,
                unit_costs_grosze: vec![],
                location_id,
                purchase_date: "2024-07-10".into(),
                vendor: None,
                notes: None,
                condition_label: None,
                extra_costs_grosze: 0,
                description: None,
                image_path: None,
                lines: vec![],
                received_free: false,
            },
        )
        .unwrap();
        location_id
    }

    #[test]
    fn open_session_does_not_change_stock_and_missing_writes_adjustment() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let location_id = seed(conn);
            let session = create_stocktake(
                conn,
                &NewStocktake {
                    name: String::new(),
                    location_id: Some(location_id),
                },
            )?;
            assert_eq!(session.counts.len(), 1);
            assert_eq!(session.counts[0].expected_qty, 1);
            assert_eq!(session.counts[0].expected_value_grosze, 1000);
            assert_eq!(session.lines.len(), 1);
            assert_eq!(session.lines[0].instance_number.as_deref(), Some("75301.1"));
            let status: String = conn.query_row(
                "SELECT status FROM inventory_items",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(status, "IN_STOCK");
            let overlap = create_stocktake(
                conn,
                &NewStocktake {
                    name: "Druga".into(),
                    location_id: Some(location_id),
                },
            );
            assert!(overlap.is_err());
            let counted = set_stocktake_counts(
                conn,
                session.summary.id,
                &[CountLine {
                    product_id: session.counts[0].product_id,
                    counted_qty: 0,
                }],
            )?;
            assert_eq!(counted.counts[0].counted_value_grosze, Some(0));
            let status_open: String = conn.query_row(
                "SELECT status FROM inventory_items",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(status_open, "IN_STOCK");
            let approved = approve_stocktake(conn, session.summary.id)?;
            let doc = approved.summary.doc_number.clone().unwrap();
            assert!(doc.starts_with("INW "));
            assert!(doc.contains('/'));
            let status_done: String = conn.query_row(
                "SELECT status FROM inventory_items",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(status_done, "MISSING");
            let cleared: Option<String> = conn.query_row(
                "SELECT instance_number FROM inventory_items",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(cleared, None);
            let blocked = crate::db::inventory::allocate_instance_number(conn, approved.counts[0].product_id)?;
            assert_eq!(blocked, "75301.2");
            let moves: i64 = conn.query_row(
                "SELECT COUNT(*) FROM stock_movements WHERE movement_type = 'ADJUSTMENT' AND reference_type = 'stocktake'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(moves, 1);
            let sales: i64 = conn.query_row("SELECT COUNT(*) FROM sale_items", [], |row| row.get(0))?;
            assert_eq!(sales, 0);
            undo_stocktake(conn, session.summary.id)?;
            let logged = crate::db::reports::list_stock_movements(conn, 50, None)?;
            assert!(logged.iter().all(|row| row.reference_type.as_deref() != Some("stocktake")));
            let restored: String = conn.query_row(
                "SELECT status FROM inventory_items",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(restored, "IN_STOCK");
            let restored_number: String = conn.query_row(
                "SELECT instance_number FROM inventory_items WHERE status = 'IN_STOCK'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(restored_number, "75301.1");
            let surplus = create_stocktake(
                conn,
                &NewStocktake {
                    name: String::new(),
                    location_id: Some(location_id),
                },
            )?;
            let extra = set_stocktake_counts(
                conn,
                surplus.summary.id,
                &[CountLine {
                    product_id: surplus.counts[0].product_id,
                    counted_qty: 2,
                }],
            )?;
            assert_eq!(extra.counts[0].counted_value_grosze, Some(2000));
            approve_stocktake(conn, surplus.summary.id)?;
            let surplus_price: i64 = conn.query_row(
                "SELECT purchase_price_grosze FROM inventory_items WHERE purchase_source = 'inwentaryzacja'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(surplus_price, 1000);
            let surplus_number: String = conn.query_row(
                "SELECT instance_number FROM inventory_items WHERE purchase_source = 'inwentaryzacja'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(surplus_number, "75301.2");
            let on_hand: i64 = conn.query_row(
                "SELECT COUNT(*) FROM inventory_items WHERE status = 'IN_STOCK'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(on_hand, 2);
            let purchases: i64 = conn.query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))?;
            assert_eq!(purchases, 1);
            undo_stocktake(conn, surplus.summary.id)?;
            let after_undo: i64 = conn.query_row(
                "SELECT COUNT(*) FROM inventory_items WHERE status = 'IN_STOCK'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(after_undo, 1);
            let listed = list_stocktakes(conn)?;
            assert!(listed.iter().all(|row| row.status != "cancelled"));
            let marked = create_stocktake(
                conn,
                &NewStocktake {
                    name: String::new(),
                    location_id: Some(location_id),
                },
            )?;
            mark_line(conn, marked.summary.id, "75301.1", "found")?;
            set_stocktake_counts(
                conn,
                marked.summary.id,
                &[CountLine {
                    product_id: marked.counts[0].product_id,
                    counted_qty: 2,
                }],
            )?;
            approve_stocktake(conn, marked.summary.id)?;
            let marked_number: String = conn.query_row(
                "SELECT instance_number FROM inventory_items
                 WHERE purchase_source = 'inwentaryzacja' AND status = 'IN_STOCK'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(marked_number, "75301.3");
            undo_stocktake(conn, marked.summary.id)?;
            let open = create_stocktake(
                conn,
                &NewStocktake {
                    name: String::new(),
                    location_id: Some(location_id),
                },
            )?;
            cancel_stocktake(conn, open.summary.id)?;
            let after_cancel = list_stocktakes(conn)?;
            assert!(after_cancel.iter().all(|row| row.id != open.summary.id));
            Ok(())
        })
        .unwrap();
    }
}

fn map_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<StocktakeSummary> {
    Ok(StocktakeSummary {
        id: row.get(0)?,
        name: row.get(1)?,
        status: row.get(2)?,
        location_id: row.get(3)?,
        product_type: row.get(4)?,
        sku: row.get(5)?,
        started_at: row.get(6)?,
        doc_number: row.get(7)?,
        unchecked: row.get::<_, Option<i64>>(8)?.unwrap_or(0),
        found: row.get::<_, Option<i64>>(9)?.unwrap_or(0),
        missing: row.get::<_, Option<i64>>(10)?.unwrap_or(0),
        surplus: row.get::<_, Option<i64>>(11)?.unwrap_or(0),
    })
}
