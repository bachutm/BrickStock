use super::DbError;
use crate::validation::{ValidatedInventoryCreate, ValidatedInventoryUpdate};
use lego_domain::next_instance_number;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryItem {
    pub id: i64,
    pub product_id: i64,
    pub product_sku: String,
    pub product_name: String,
    pub product_series: Option<String>,
    pub product_type: String,
    pub instance_number: String,
    pub purchase_price_grosze: i64,
    pub purchase_date: Option<String>,
    pub purchase_source: Option<String>,
    pub condition_label: Option<String>,
    pub market_value_grosze: i64,
    pub location_id: Option<i64>,
    pub location_name: Option<String>,
    pub status: String,
    pub notes: Option<String>,
    pub allocated_extra_grosze: i64,
    pub photo_count: i64,
    pub first_photo_id: Option<i64>,
    pub display_photo_id: Option<i64>,
    pub product_image_path: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub bl_value_grosze: Option<i64>,
    pub bo_value_grosze: Option<i64>,
    pub bl_min_value_grosze: Option<i64>,
    pub bo_min_value_grosze: Option<i64>,
    pub bl_max_value_grosze: Option<i64>,
    pub bo_max_value_grosze: Option<i64>,
    pub received_free: bool,
    pub purchase_id: Option<i64>,
    pub product_release_year: Option<i32>,
    pub product_piece_count: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryPhotoMeta {
    pub id: i64,
    pub inventory_item_id: i64,
    pub file_name: String,
    pub mime_type: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryPhotoData {
    pub id: i64,
    pub inventory_item_id: i64,
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct InventoryListQuery {
    pub query: Option<String>,
    pub status: Option<String>,
    pub product_id: Option<i64>,
    pub location_id: Option<i64>,
    pub product_type: Option<String>,
    pub series: Option<String>,
    pub condition_label: Option<String>,
    pub has_photos: Option<bool>,
    pub sort_by: String,
    pub sort_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryCounts {
    pub in_stock: i64,
    pub reserved: i64,
    pub sold: i64,
}

pub fn count_by_status(conn: &Connection) -> Result<InventoryCounts, DbError> {
    let mut counts = InventoryCounts {
        in_stock: 0,
        reserved: 0,
        sold: 0,
    };
    let mut stmt = conn.prepare(
        "SELECT status, COUNT(*) FROM inventory_items GROUP BY status",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    for row in rows {
        let (status, count) = row?;
        match status.as_str() {
            "IN_STOCK" => counts.in_stock = count,
            "RESERVED" => counts.reserved = count,
            "SOLD" => counts.sold = count,
            _ => {}
        }
    }
    Ok(counts)
}

pub fn get_item(conn: &Connection, id: i64) -> Result<Option<InventoryItem>, DbError> {
    let item = conn
        .query_row(
            &select_sql("WHERE i.id = ?1"),
            [id],
            map_item,
        )
        .optional()?;
    Ok(item)
}

pub fn list_items(
    conn: &Connection,
    query: &InventoryListQuery,
) -> Result<Vec<InventoryItem>, DbError> {
    let sort_by = match query.sort_by.as_str() {
        "product_sku" => "p.sku COLLATE NOCASE",
        "product_name" => "p.name COLLATE NOCASE",
        "product_series" => "p.series COLLATE NOCASE",
        "product_type" => "p.product_type COLLATE NOCASE",
        "condition_label" => "i.condition_label COLLATE NOCASE",
        "location_name" => "l.name COLLATE NOCASE",
        "purchase_date" => "i.purchase_date",
        "purchase_price_grosze" => "i.purchase_price_grosze",
        "market_value_grosze" => "i.market_value_grosze",
        "status" => "i.status",
        "photo_count" => "IFNULL(ph.photo_count, 0)",
        _ => "i.instance_number COLLATE NOCASE",
    };
    let sort_dir = if query.sort_dir.eq_ignore_ascii_case("desc") {
        "DESC"
    } else {
        "ASC"
    };

    let mut sql = select_sql("WHERE 1 = 1");
    let mut values: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

    if let Some(raw) = query.query.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        sql.push_str(
            " AND (i.instance_number LIKE ? ESCAPE '\\'
              OR p.sku LIKE ? ESCAPE '\\'
              OR p.name LIKE ? ESCAPE '\\'
              OR IFNULL(p.series, '') LIKE ? ESCAPE '\\')",
        );
        let pattern = like_pattern(raw);
        values.push(Box::new(pattern.clone()));
        values.push(Box::new(pattern.clone()));
        values.push(Box::new(pattern.clone()));
        values.push(Box::new(pattern));
    }

    if let Some(status) = query.status.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        let status = status.to_uppercase();
        // UI: „W magazynie” = IN_STOCK + RESERVED
        if status == "IN_STOCK" || status == "IN_WAREHOUSE" {
            sql.push_str(" AND i.status IN ('IN_STOCK', 'RESERVED')");
        } else {
            sql.push_str(" AND i.status = ?");
            values.push(Box::new(status));
        }
    } else {
        sql.push_str(" AND i.status != 'MISSING'");
    }

    if let Some(product_id) = query.product_id {
        sql.push_str(" AND i.product_id = ?");
        values.push(Box::new(product_id));
    }

    if let Some(location_id) = query.location_id {
        sql.push_str(" AND i.location_id = ?");
        values.push(Box::new(location_id));
    }

    if let Some(product_type) = query
        .product_type
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        sql.push_str(" AND p.product_type = ?");
        values.push(Box::new(product_type.to_uppercase()));
    }

    if let Some(series) = query
        .series
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        sql.push_str(" AND IFNULL(p.series, '') = ?");
        values.push(Box::new(series.to_string()));
    }

    if let Some(condition) = query
        .condition_label
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        sql.push_str(&condition_filter_sql(condition));
        for part in condition.split(',').map(str::trim).filter(|part| !part.is_empty()) {
            if condition_filter_one(part).contains('?') {
                values.push(Box::new(part.to_string()));
            }
        }
    }

    if let Some(has_photos) = query.has_photos {
        if has_photos {
            sql.push_str(
                " AND (IFNULL(p.image_path, '') != ''
                    OR EXISTS (SELECT 1 FROM inventory_photos ip WHERE ip.inventory_item_id = i.id))",
            );
        } else {
            sql.push_str(
                " AND IFNULL(p.image_path, '') = ''
                  AND NOT EXISTS (SELECT 1 FROM inventory_photos ip WHERE ip.inventory_item_id = i.id)",
            );
        }
    }

    sql.push_str(&format!(" ORDER BY {sort_by} {sort_dir}, i.id ASC"));

    let mut stmt = conn.prepare(&sql)?;
    let params_refs: Vec<&dyn rusqlite::types::ToSql> = values.iter().map(|v| v.as_ref()).collect();
    let rows = stmt.query_map(params_refs.as_slice(), map_item)?;
    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    Ok(items)
}

pub fn allocate_instance_number(conn: &Connection, product_id: i64) -> Result<String, DbError> {
    let sku: String = conn.query_row(
        "SELECT sku FROM products WHERE id = ?1",
        [product_id],
        |row| row.get(0),
    )?;

    let mut stmt = conn.prepare(
        "SELECT instance_number FROM inventory_items
         WHERE product_id = ?1 AND instance_number IS NOT NULL
         UNION
         SELECT l.previous_instance_number
         FROM stocktake_lines l
         JOIN inventory_items i ON i.id = l.inventory_item_id
         WHERE i.product_id = ?1 AND l.previous_instance_number IS NOT NULL",
    )?;
    let existing: Vec<String> = stmt
        .query_map([product_id], |row| row.get(0))?
        .collect::<Result<Vec<_>, _>>()?;

    next_instance_number(&sku, &existing).map_err(|err| DbError::Business(err.to_string()))
}

pub fn insert_item(
    conn: &Connection,
    input: &ValidatedInventoryCreate,
    instance_number: &str,
) -> Result<i64, DbError> {
    conn.execute(
        "INSERT INTO inventory_items (
            product_id, instance_number, purchase_price_grosze, purchase_date,
            purchase_source, condition_label, market_value_grosze, location_id,
            status, notes, allocated_extra_grosze
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            input.product_id,
            instance_number,
            input.purchase_price_grosze,
            input.purchase_date,
            input.purchase_source,
            input.condition_label,
            input.market_value_grosze,
            input.location_id,
            input.status,
            input.notes,
            input.allocated_extra_grosze,
        ],
    )?;
    let id = conn.last_insert_rowid();
    if input.market_value_grosze > 0 {
        insert_price_history(conn, id, input.market_value_grosze, "utworzenie egzemplarza")?;
    }
    // Lokalizacja startowa idzie w ruchu PURCHASE / imporcie — bez osobnego LOCATION_CHANGE.
    Ok(id)
}

pub fn update_item(
    conn: &Connection,
    id: i64,
    input: &ValidatedInventoryUpdate,
) -> Result<bool, DbError> {
    let tx = conn.unchecked_transaction()?;
    let current = match get_item(&tx, id)? {
        Some(item) => item,
        None => return Ok(false),
    };
    if current.status == "SOLD" {
        return Err(DbError::Business(
            "Nie można edytować sprzedanego egzemplarza".into(),
        ));
    }
    if current.status == "MISSING" {
        return Err(DbError::Business(
            "Nie można edytować brakującego egzemplarza".into(),
        ));
    }

    let changed = tx.execute(
        "UPDATE inventory_items SET
            purchase_date = ?2,
            purchase_source = ?3,
            condition_label = ?4,
            market_value_grosze = ?5,
            location_id = ?6,
            status = ?7,
            notes = ?8,
            received_free = ?9,
            purchase_price_grosze = CASE WHEN ?9 = 1 THEN 0 ELSE ?1 END,
            updated_at = datetime('now')
         WHERE id = ?10",
        params![
            input.purchase_price_grosze,
            input.purchase_date,
            input.purchase_source,
            input.condition_label,
            input.market_value_grosze,
            input.location_id,
            input.status,
            input.notes,
            i64::from(input.received_free),
            id,
        ],
    )?;

    if changed > 0 && current.market_value_grosze != input.market_value_grosze {
        insert_price_history(&tx, id, input.market_value_grosze, "aktualizacja wyceny")?;
    }
    if changed > 0 {
        let mut edited = Vec::new();
        if current.purchase_price_grosze != input.purchase_price_grosze {
            edited.push("koszt");
        }
        if current.purchase_date != input.purchase_date {
            edited.push("data");
        }
        if current.purchase_source != input.purchase_source {
            edited.push("źródło");
        }
        if current.condition_label != input.condition_label {
            edited.push("stan");
        }
        if current.market_value_grosze != input.market_value_grosze {
            edited.push("wycena");
        }
        if current.status != input.status {
            edited.push("status");
        }
        if current.notes != input.notes {
            edited.push("notatka");
        }
        if !edited.is_empty() {
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, from_status, to_status, note
                 ) VALUES (?1, 'ADJUSTMENT', ?2, ?3, ?4)",
                params![
                    id,
                    current.status,
                    input.status,
                    format!("Edycja: {}", edited.join(", "))
                ],
            )?;
        }
    }
    if changed > 0 && current.location_id != input.location_id {
        tx.execute(
            "INSERT INTO stock_movements (
                inventory_item_id, movement_type, from_location_id, to_location_id,
                from_status, to_status, note
             ) VALUES (?1, 'LOCATION_CHANGE', ?2, ?3, ?4, ?5, ?6)",
            params![
                id,
                current.location_id,
                input.location_id,
                current.status,
                input.status,
                "zmiana lokalizacji przy edycji egzemplarza"
            ],
        )?;
    }
    tx.commit()?;
    Ok(changed > 0)
}

pub fn delete_item(conn: &Connection, id: i64) -> Result<DeleteOutcome, DbError> {
    let Some(item) = get_item(conn, id)? else {
        return Ok(DeleteOutcome::NotFound);
    };
    if item.status == "SOLD" {
        return Ok(DeleteOutcome::SoldLocked);
    }

    let sales: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sale_items WHERE inventory_item_id = ?1",
        [id],
        |row| row.get(0),
    )?;
    let movements: i64 = conn.query_row(
        "SELECT COUNT(*) FROM stock_movements WHERE inventory_item_id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if sales > 0 || movements > 0 {
        return Ok(DeleteOutcome::HasHistory);
    }

    conn.execute("DELETE FROM inventory_photos WHERE inventory_item_id = ?1", [id])?;
    conn.execute("DELETE FROM price_history WHERE inventory_item_id = ?1", [id])?;
    conn.execute("DELETE FROM inventory_items WHERE id = ?1", [id])?;
    crate::db::settings::delete_setting(conn, &display_photo_key(id))?;
    Ok(DeleteOutcome::Deleted)
}

// shortcut: wybór grafiki siedzi w app_settings, kolumna inventory_items.display_photo_id gdy schemat 30
fn display_photo_key(item_id: i64) -> String {
    format!("inventory.display_photo.{item_id}")
}

pub fn set_display_photo(
    conn: &Connection,
    inventory_item_id: i64,
    photo_id: Option<i64>,
) -> Result<(), DbError> {
    if get_item(conn, inventory_item_id)?.is_none() {
        return Err(DbError::Business("Nie znaleziono egzemplarza".into()));
    }
    let key = display_photo_key(inventory_item_id);
    let Some(photo_id) = photo_id.filter(|id| *id > 0) else {
        crate::db::settings::delete_setting(conn, &key)?;
        return Ok(());
    };
    let owner: Option<i64> = conn
        .query_row(
            "SELECT inventory_item_id FROM inventory_photos WHERE id = ?1",
            [photo_id],
            |row| row.get(0),
        )
        .optional()?;
    if owner != Some(inventory_item_id) {
        return Err(DbError::Business("Nie znaleziono zdjęcia".into()));
    }
    crate::db::settings::set_setting(conn, &key, &photo_id.to_string())?;
    Ok(())
}

const MAX_PHOTO_BYTES: usize = 8 * 1024 * 1024;

fn catalog_copy_file_name(image_path: Option<&str>) -> Option<String> {
    let path = image_path.map(str::trim).filter(|value| !value.is_empty())?;
    std::path::Path::new(path)
        .file_name()
        .and_then(|value| value.to_str())
        .map(str::to_string)
}

fn is_catalog_copy(file_name: &str, catalog_file: Option<&str>) -> bool {
    catalog_file.is_some_and(|name| name.eq_ignore_ascii_case(file_name))
}

pub fn list_photos(
    conn: &Connection,
    inventory_item_id: i64,
) -> Result<Vec<InventoryPhotoMeta>, DbError> {
    let catalog_file = conn
        .query_row(
            "SELECT p.image_path
             FROM inventory_items i
             JOIN products p ON p.id = i.product_id
             WHERE i.id = ?1",
            [inventory_item_id],
            |row| row.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten();
    let catalog_file = catalog_copy_file_name(catalog_file.as_deref());
    let mut stmt = conn.prepare(
        "SELECT id, inventory_item_id, file_name, mime_type, created_at
         FROM inventory_photos
         WHERE inventory_item_id = ?1
         ORDER BY created_at DESC, id DESC",
    )?;
    let rows = stmt.query_map([inventory_item_id], |row| {
        Ok(InventoryPhotoMeta {
            id: row.get(0)?,
            inventory_item_id: row.get(1)?,
            file_name: row.get(2)?,
            mime_type: row.get(3)?,
            created_at: row.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        let photo = row?;
        if is_catalog_copy(&photo.file_name, catalog_file.as_deref()) {
            continue;
        }
        out.push(photo);
    }
    Ok(out)
}

pub fn get_photo(conn: &Connection, id: i64) -> Result<Option<InventoryPhotoData>, DbError> {
    let row = conn
        .query_row(
            "SELECT id, inventory_item_id, file_name, mime_type, bytes, created_at
             FROM inventory_photos WHERE id = ?1",
            [id],
            |row| {
                let bytes: Vec<u8> = row.get(4)?;
                Ok(InventoryPhotoData {
                    id: row.get(0)?,
                    inventory_item_id: row.get(1)?,
                    file_name: row.get(2)?,
                    mime_type: row.get(3)?,
                    data_base64: base64_encode(&bytes),
                    created_at: row.get(5)?,
                })
            },
        )
        .optional()?;
    Ok(row)
}

pub fn add_photo_from_path(
    conn: &Connection,
    inventory_item_id: i64,
    source_path: &str,
) -> Result<InventoryPhotoMeta, DbError> {
    let path = std::path::Path::new(source_path);
    let file_name = path
        .file_name()
        .and_then(|v| v.to_str())
        .filter(|v| !v.is_empty())
        .ok_or_else(|| DbError::Business("Nieprawidłowa nazwa pliku zdjęcia".into()))?
        .to_string();
    let bytes = std::fs::read(path).map_err(DbError::Io)?;
    add_photo_from_bytes(conn, inventory_item_id, &file_name, &bytes)
}

pub fn add_photo_from_bytes(
    conn: &Connection,
    inventory_item_id: i64,
    file_name: &str,
    bytes: &[u8],
) -> Result<InventoryPhotoMeta, DbError> {
    if get_item(conn, inventory_item_id)?.is_none() {
        return Err(DbError::Business("Nie znaleziono egzemplarza".into()));
    }
    if file_name.trim().is_empty() {
        return Err(DbError::Business("Nieprawidłowa nazwa pliku zdjęcia".into()));
    }
    if bytes.is_empty() {
        return Err(DbError::Business("Plik zdjęcia jest pusty".into()));
    }
    if bytes.len() > MAX_PHOTO_BYTES {
        return Err(DbError::Business("Zdjęcie za duże (max 8 MB)".into()));
    }

    let mime_type = mime_from_name_and_bytes(file_name, bytes)
        .ok_or_else(|| {
            DbError::Business("Dozwolone pliki graficzne: JPG, PNG, WEBP, GIF, BMP, TIFF, SVG, AVIF, ICO, HEIC".into())
        })?;
    let file_name = file_name.to_string();

    conn.execute(
        "INSERT INTO inventory_photos (inventory_item_id, file_name, mime_type, bytes)
         VALUES (?1, ?2, ?3, ?4)",
        params![inventory_item_id, file_name, mime_type, bytes],
    )?;
    let id = conn.last_insert_rowid();
    conn.execute(
        "UPDATE inventory_items SET updated_at = datetime('now') WHERE id = ?1",
        [inventory_item_id],
    )?;
    conn.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type,
            reference_type, reference_id, note
         ) VALUES (?1, 'ADJUSTMENT', 'photo', ?2, ?3)",
        params![
            inventory_item_id,
            id,
            format!("Dodano zdjęcie: {file_name}")
        ],
    )?;

    Ok(InventoryPhotoMeta {
        id,
        inventory_item_id,
        file_name,
        mime_type: mime_type.to_string(),
        created_at: conn.query_row(
            "SELECT created_at FROM inventory_photos WHERE id = ?1",
            [id],
            |row| row.get(0),
        )?,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneHit {
    pub id: i64,
    pub instance_number: String,
    pub sku: String,
    pub name: String,
    pub location_name: Option<String>,
    pub status: String,
    pub condition_label: Option<String>,
    pub purchase_price_grosze: i64,
    pub market_value_grosze: i64,
}

fn map_phone_hit(row: &rusqlite::Row<'_>) -> rusqlite::Result<PhoneHit> {
    Ok(PhoneHit {
        id: row.get(0)?,
        instance_number: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
        sku: row.get(2)?,
        name: row.get(3)?,
        location_name: row.get(4)?,
        status: row.get(5)?,
        condition_label: row.get(6)?,
        purchase_price_grosze: row.get(7)?,
        market_value_grosze: row.get(8)?,
    })
}

fn phone_hit_sql() -> String {
    let label = crate::db::locations::location_label_expr("l");
    format!(
        "SELECT i.id, i.instance_number, p.sku, p.name, {label}, i.status, i.condition_label,
                i.purchase_price_grosze, i.market_value_grosze
         FROM inventory_items i
         JOIN products p ON p.id = i.product_id
         LEFT JOIN locations l ON l.id = i.location_id"
    )
}

pub fn find_phone_hit(
    conn: &Connection,
    instance: Option<&str>,
    sku: Option<&str>,
) -> Result<PhoneHit, DbError> {
    if let Some(number) = instance.map(str::trim).filter(|v| !v.is_empty()) {
        let mut stmt = conn.prepare(&format!(
            "{} WHERE i.instance_number = ?1 COLLATE NOCASE LIMIT 2",
            phone_hit_sql()
        ))?;
        let rows: Vec<PhoneHit> = stmt
            .query_map([number], map_phone_hit)?
            .collect::<Result<Vec<_>, _>>()?;
        if rows.len() == 1 {
            return Ok(rows.into_iter().next().expect("len 1"));
        }
        if rows.len() > 1 {
            return Err(DbError::Business("many".into()));
        }
    }
    let Some(sku) = sku.map(str::trim).filter(|v| !v.is_empty()) else {
        return Err(DbError::Business("not_found".into()));
    };
    let resolved = resolve_product_sku(conn, sku)?.unwrap_or_else(|| sku.to_string());
    let mut stmt = conn.prepare(&format!(
        "{} WHERE p.sku = ?1 COLLATE NOCASE AND i.status IN ('IN_STOCK', 'RESERVED') LIMIT 3",
        phone_hit_sql()
    ))?;
    let rows: Vec<PhoneHit> = stmt
        .query_map([&resolved], map_phone_hit)?
        .collect::<Result<Vec<_>, _>>()?;
    match rows.len() {
        1 => Ok(rows.into_iter().next().expect("len 1")),
        0 => Err(DbError::Business("not_found".into())),
        _ => Err(DbError::Business("many".into())),
    }
}

pub fn set_phone_status(conn: &Connection, id: i64, status: &str) -> Result<PhoneHit, DbError> {
    if status != "IN_STOCK" && status != "RESERVED" {
        return Err(DbError::Business("status".into()));
    }
    let tx = conn.unchecked_transaction()?;
    let current = get_item(&tx, id)?.ok_or_else(|| DbError::Business("not_found".into()))?;
    if current.status == "SOLD" {
        return Err(DbError::Business("sold".into()));
    }
    if current.status != "IN_STOCK" && current.status != "RESERVED" {
        return Err(DbError::Business("status".into()));
    }
    if current.status != status {
        tx.execute(
            "UPDATE inventory_items SET status = ?1, updated_at = datetime('now') WHERE id = ?2",
            params![status, id],
        )?;
        tx.execute(
            "INSERT INTO stock_movements (
                inventory_item_id, movement_type, from_status, to_status, note
             ) VALUES (?1, 'ADJUSTMENT', ?2, ?3, 'telefon')",
            params![id, current.status, status],
        )?;
    }
    tx.commit()?;
    find_phone_hit_by_id(conn, id)
}

pub fn find_phone_hit_by_id(conn: &Connection, id: i64) -> Result<PhoneHit, DbError> {
    conn.query_row(
        &format!("{} WHERE i.id = ?1", phone_hit_sql()),
        [id],
        map_phone_hit,
    )
    .optional()
    .map_err(DbError::from)?
    .ok_or_else(|| DbError::Business("not_found".into()))
}

pub fn save_catalog_sku_file(
    conn: &Connection,
    dir: &std::path::Path,
    sku: &str,
    bytes: &[u8],
    mime: &str,
) -> Result<String, DbError> {
    if bytes.is_empty() || bytes.len() > MAX_PHOTO_BYTES {
        return Err(DbError::Business("too_big".into()));
    }
    std::fs::create_dir_all(dir)?;
    let ext = match mime {
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => "jpg",
    };
    let stem = catalog_stem(sku);
    let path = dir.join(format!("{stem}.{ext}"));
    std::fs::write(&path, bytes)?;
    let stored = path.display().to_string();
    conn.execute(
        "UPDATE products SET image_path = ?1, updated_at = datetime('now') WHERE sku = ?2 COLLATE NOCASE",
        params![stored, sku],
    )?;
    Ok(stored)
}

fn catalog_stem(sku: &str) -> String {
    let safe: String = sku
        .trim()
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    if safe.is_empty() {
        "sku".into()
    } else {
        safe
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogImage {
    pub sku: String,
    pub mime_type: String,
    pub data_base64: String,
}

/// Warianty SKU: `75301` / `75301-1` / `SKU 75301`.
pub fn catalog_sku_candidates(sku: &str) -> Vec<String> {
    let raw = sku.trim();
    if raw.is_empty() {
        return Vec::new();
    }
    let mut out: Vec<String> = Vec::new();
    fn push(out: &mut Vec<String>, value: String) {
        if value.is_empty() {
            return;
        }
        if !out
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(&value))
        {
            out.push(value);
        }
    }
    push(&mut out, raw.to_string());
    let stripped = if raw.len() >= 3 && raw[..3].eq_ignore_ascii_case("sku") {
        raw[3..]
            .trim_start_matches(|c: char| c == ' ' || c == '-' || c == '_')
            .to_string()
    } else {
        raw.to_string()
    };
    push(&mut out, stripped.clone());
    push(&mut out, format!("SKU {stripped}"));
    push(&mut out, format!("SKU-{stripped}"));
    push(&mut out, format!("SKU{stripped}"));
    let bases = out.clone();
    for item in bases {
        if let Some(base) = item.strip_suffix("-1") {
            if !base.is_empty() {
                push(&mut out, base.to_string());
            }
        } else if !item.contains('-') {
            push(&mut out, format!("{item}-1"));
        }
    }
    out
}

pub fn resolve_product_sku(conn: &Connection, sku: &str) -> Result<Option<String>, DbError> {
    for cand in catalog_sku_candidates(sku) {
        let found: Option<String> = conn
            .query_row("SELECT sku FROM products WHERE sku = ?1", [&cand], |row| {
                row.get(0)
            })
            .optional()?;
        if found.is_some() {
            return Ok(found);
        }
    }
    Ok(None)
}

pub fn find_catalog_image_path(
    conn: &Connection,
    images_dir: &std::path::Path,
    sku: &str,
) -> Result<Option<String>, DbError> {
    for cand in catalog_sku_candidates(sku) {
        let stored: Option<String> = conn
            .query_row(
                "SELECT image_path FROM products WHERE sku = ?1",
                [&cand],
                |row| row.get(0),
            )
            .optional()?
            .flatten();
        if let Some(path) = stored {
            if std::path::Path::new(&path).is_file() {
                return Ok(Some(path));
            }
        }
    }
    Ok(existing_file_in_dir(images_dir, sku))
}

pub fn read_catalog_image(
    conn: &Connection,
    images_dir: &std::path::Path,
    sku: &str,
) -> Result<Option<CatalogImage>, DbError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Ok(None);
    }
    let Some(path) = find_catalog_image_path(conn, images_dir, sku)? else {
        return Ok(None);
    };
    let bytes = std::fs::read(&path)?;
    if bytes.len() < 80 {
        return Ok(None);
    }
    let file_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("sku.jpg");
    let mime = mime_from_name_and_bytes(file_name, &bytes).unwrap_or("image/jpeg");
    Ok(Some(CatalogImage {
        sku: sku.to_string(),
        mime_type: mime.to_string(),
        data_base64: base64_encode(&bytes),
    }))
}

pub fn read_catalog_image_bytes(
    conn: &Connection,
    images_dir: &std::path::Path,
    sku: &str,
) -> Result<Option<(Vec<u8>, &'static str)>, DbError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Ok(None);
    }
    let Some(path) = find_catalog_image_path(conn, images_dir, sku)? else {
        return Ok(None);
    };
    let bytes = std::fs::read(&path)?;
    if bytes.len() < 80 {
        return Ok(None);
    }
    let file_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("sku.jpg");
    let mime = mime_from_name_and_bytes(file_name, &bytes).unwrap_or("image/jpeg");
    Ok(Some((bytes, mime)))
}

fn condition_filter_sql(condition: &str) -> String {
    let parts: Vec<&str> = condition
        .split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect();
    if parts.len() > 1 {
        let clauses: Vec<String> = parts
            .iter()
            .map(|part| {
                condition_filter_one(part)
                    .trim_start_matches(" AND ")
                    .to_string()
            })
            .collect();
        return format!(
            " AND ({})",
            clauses
                .iter()
                .map(|clause| format!("({clause})"))
                .collect::<Vec<_>>()
                .join(" OR ")
        );
    }
    condition_filter_one(parts.first().copied().unwrap_or(condition))
}

fn condition_filter_one(condition: &str) -> String {
    match condition {
        "New" | "Nowy" => " AND (
            i.condition_label IN ('New', 'Nowy', 'N')
            OR i.condition_label LIKE 'New ·%'
            OR i.condition_label LIKE 'Nowy%'
            OR i.condition_label LIKE '%Sealed%'
            OR i.condition_label LIKE '%zafoli%'
        )"
        .into(),
        "Used" | "Używany" => " AND (
            i.condition_label IN ('Used', 'Używany', 'U', 'Complete', 'Incomplete', 'Złożony', 'Zbudowany')
            OR i.condition_label LIKE 'Used ·%'
            OR i.condition_label LIKE '%Używ%'
            OR i.condition_label LIKE '%Uzyw%'
            OR i.condition_label LIKE '%Complete%'
            OR i.condition_label LIKE '%Incomplete%'
            OR i.condition_label LIKE '%niekomplet%'
        )"
        .into(),
        "Sealed" => " AND (
            i.condition_label IN ('Sealed', 'Zafoliowany', 'Zafoliowane')
            OR i.condition_label LIKE '%Sealed%'
            OR i.condition_label LIKE '%zafoli%'
        )"
        .into(),
        "Complete" => " AND (
            i.condition_label IN ('Complete', 'Złożony', 'Zbudowany')
            OR i.condition_label LIKE '% · Complete'
            OR i.condition_label LIKE '%komplet%'
        ) AND IFNULL(i.condition_label, '') NOT LIKE '%Incomplete%'
          AND IFNULL(i.condition_label, '') NOT LIKE '%niekomplet%'"
            .into(),
        "Incomplete" => " AND (
            i.condition_label IN ('Incomplete')
            OR i.condition_label LIKE '%Incomplete%'
            OR i.condition_label LIKE '%niekomplet%'
        )"
        .into(),
        _ => " AND i.condition_label = ?".into(),
    }
}

fn existing_file_in_dir(dir: &std::path::Path, sku: &str) -> Option<String> {
    for cand in catalog_sku_candidates(sku) {
        let safe: String = cand
            .chars()
            .map(|ch| {
                if ch.is_ascii_alphanumeric() || ch == '-' {
                    ch
                } else {
                    '_'
                }
            })
            .collect();
        for ext in ["jpg", "png", "jpeg", "webp"] {
            let path = dir.join(format!("{safe}.{ext}"));
            if path.is_file() {
                return Some(path.display().to_string());
            }
        }
    }
    None
}

pub fn delete_photo(conn: &Connection, id: i64) -> Result<bool, DbError> {
    let meta: Option<(i64, String)> = conn
        .query_row(
            "SELECT inventory_item_id, file_name FROM inventory_photos WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((item_id, file_name)) = meta else {
        return Ok(false);
    };
    conn.execute("DELETE FROM inventory_photos WHERE id = ?1", [id])?;
    conn.execute(
        "UPDATE inventory_items SET updated_at = datetime('now') WHERE id = ?1",
        [item_id],
    )?;
    conn.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type,
            reference_type, reference_id, note
         ) VALUES (?1, 'ADJUSTMENT', 'photo_delete', ?2, ?3)",
        params![item_id, id, format!("Usunięto zdjęcie: {file_name}")],
    )?;
    Ok(true)
}

fn mime_from_name_and_bytes(file_name: &str, bytes: &[u8]) -> Option<&'static str> {
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") || looks_jpeg(bytes) {
        return Some("image/jpeg");
    }
    if lower.ends_with(".png") || looks_png(bytes) {
        return Some("image/png");
    }
    if lower.ends_with(".webp") || looks_webp(bytes) {
        return Some("image/webp");
    }
    if lower.ends_with(".gif") || looks_gif(bytes) {
        return Some("image/gif");
    }
    if lower.ends_with(".bmp") || looks_bmp(bytes) {
        return Some("image/bmp");
    }
    if lower.ends_with(".tif") || lower.ends_with(".tiff") || looks_tiff(bytes) {
        return Some("image/tiff");
    }
    if lower.ends_with(".svg") || looks_svg(bytes) {
        return Some("image/svg+xml");
    }
    if lower.ends_with(".avif") || looks_avif(bytes) {
        return Some("image/avif");
    }
    if lower.ends_with(".ico") || looks_ico(bytes) {
        return Some("image/x-icon");
    }
    if lower.ends_with(".heic") || lower.ends_with(".heif") || looks_heic(bytes) {
        return Some("image/heic");
    }
    if lower.ends_with(".jfif") {
        return Some("image/jpeg");
    }
    None
}

fn looks_jpeg(bytes: &[u8]) -> bool {
    bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF
}

fn looks_png(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A])
}

fn looks_gif(bytes: &[u8]) -> bool {
    bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")
}

fn looks_webp(bytes: &[u8]) -> bool {
    bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP"
}

fn looks_bmp(bytes: &[u8]) -> bool {
    bytes.starts_with(b"BM")
}

fn looks_tiff(bytes: &[u8]) -> bool {
    bytes.starts_with(b"II*\0") || bytes.starts_with(b"MM\0*")
}

fn looks_svg(bytes: &[u8]) -> bool {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(256)]).to_ascii_lowercase();
    head.contains("<svg")
}

fn looks_avif(bytes: &[u8]) -> bool {
    bytes.len() >= 12 && &bytes[4..8] == b"ftyp" && (&bytes[8..12] == b"avif" || &bytes[8..12] == b"avis")
}

fn looks_ico(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0, 0, 1, 0])
}

fn looks_heic(bytes: &[u8]) -> bool {
    bytes.len() >= 12
        && &bytes[4..8] == b"ftyp"
        && matches!(&bytes[8..12], b"heic" | b"heif" | b"mif1" | b"msf1")
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeleteOutcome {
    Deleted,
    NotFound,
    SoldLocked,
    HasHistory,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceHistoryRow {
    pub id: i64,
    pub inventory_item_id: i64,
    pub instance_number: String,
    pub product_id: i64,
    pub product_sku: String,
    pub market_value_grosze: i64,
    pub recorded_at: String,
    pub note: Option<String>,
    /// market | manual | unknown | demo — z notatki zapisu, bez dopisywania historii.
    pub origin: String,
}

pub fn price_origin(note: Option<&str>) -> &'static str {
    let Some(note) = note.map(str::trim).filter(|value| !value.is_empty()) else {
        return "unknown";
    };
    let lower = note.to_lowercase();
    if lower.starts_with("demo") || lower.contains("przykład") || lower.contains("przyklad") {
        return "demo";
    }
    if lower.contains("bricklink")
        || lower.contains("brickowl")
        || lower.contains("wyceny rynkowej")
    {
        return "market";
    }
    "manual"
}

pub fn list_price_history_for_item(
    conn: &Connection,
    inventory_item_id: i64,
) -> Result<Vec<PriceHistoryRow>, DbError> {
    list_price_history(conn, "h.inventory_item_id = ?1", inventory_item_id)
}

pub fn list_price_history_for_product(
    conn: &Connection,
    product_id: i64,
) -> Result<Vec<PriceHistoryRow>, DbError> {
    list_price_history(conn, "i.product_id = ?1", product_id)
}

fn list_price_history(
    conn: &Connection,
    filter: &str,
    id: i64,
) -> Result<Vec<PriceHistoryRow>, DbError> {
    let sql = format!(
        "SELECT h.id, h.inventory_item_id, i.instance_number, i.product_id, p.sku,
                h.market_value_grosze, h.recorded_at, h.note
         FROM price_history h
         JOIN inventory_items i ON i.id = h.inventory_item_id
         JOIN products p ON p.id = i.product_id
         WHERE {filter}
         ORDER BY h.recorded_at DESC, h.id DESC
         LIMIT 500"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([id], |row| {
        let note: Option<String> = row.get(7)?;
        Ok(PriceHistoryRow {
            id: row.get(0)?,
            inventory_item_id: row.get(1)?,
            instance_number: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            product_id: row.get(3)?,
            product_sku: row.get(4)?,
            market_value_grosze: row.get(5)?,
            recorded_at: row.get(6)?,
            origin: price_origin(note.as_deref()).to_string(),
            note,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn insert_price_history(
    conn: &Connection,
    inventory_item_id: i64,
    market_value_grosze: i64,
    note: &str,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO price_history (inventory_item_id, market_value_grosze, note)
         VALUES (?1, ?2, ?3)",
        params![inventory_item_id, market_value_grosze, note],
    )?;
    Ok(())
}

fn select_sql(where_clause: &str) -> String {
    let location_label = crate::db::locations::location_label_expr("l");
    format!(
        "SELECT i.id, i.product_id, p.sku, p.name, p.series, p.product_type, i.instance_number,
                i.purchase_price_grosze, i.purchase_date, i.purchase_source,
                i.condition_label, i.market_value_grosze, i.location_id, {location_label},
                i.status, i.notes, i.allocated_extra_grosze,
                IFNULL(ph.photo_count, 0),
                ph.first_photo_id,
                p.image_path,
                i.created_at, i.updated_at,
                p.bl_price_grosze,
                p.bo_price_grosze,
                p.bl_min_price_grosze,
                p.bo_min_price_grosze,
                p.bl_max_price_grosze,
                p.bo_max_price_grosze,
                i.received_free,
                (SELECT pi.purchase_id FROM purchase_items pi WHERE pi.inventory_item_id = i.id LIMIT 1),
                p.release_year,
                p.piece_count,
                (SELECT CAST(s.value AS INTEGER)
                 FROM app_settings s
                 WHERE s.key = 'inventory.display_photo.' || i.id
                   AND EXISTS (
                     SELECT 1 FROM inventory_photos ip
                     WHERE ip.id = CAST(s.value AS INTEGER)
                       AND ip.inventory_item_id = i.id
                   ))
         FROM inventory_items i
         JOIN products p ON p.id = i.product_id
         LEFT JOIN locations l ON l.id = i.location_id
         LEFT JOIN (
            SELECT ip.inventory_item_id, COUNT(*) AS photo_count, MIN(ip.id) AS first_photo_id
            FROM inventory_photos ip
            JOIN inventory_items ii ON ii.id = ip.inventory_item_id
            JOIN products pp ON pp.id = ii.product_id
            WHERE IFNULL(pp.image_path, '') = ''
               OR (
                    ip.file_name != pp.image_path
                    AND pp.image_path NOT LIKE '%/' || ip.file_name
                    AND pp.image_path NOT LIKE '%\\' || ip.file_name
               )
            GROUP BY ip.inventory_item_id
         ) ph ON ph.inventory_item_id = i.id
         {where_clause}"
    )
}

fn map_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<InventoryItem> {
    Ok(InventoryItem {
        id: row.get(0)?,
        product_id: row.get(1)?,
        product_sku: row.get(2)?,
        product_name: row.get(3)?,
        product_series: row.get(4)?,
        product_type: row.get(5)?,
        instance_number: row.get::<_, Option<String>>(6)?.unwrap_or_default(),
        purchase_price_grosze: row.get(7)?,
        purchase_date: row.get(8)?,
        purchase_source: row.get(9)?,
        condition_label: row.get(10)?,
        market_value_grosze: row.get(11)?,
        location_id: row.get(12)?,
        location_name: row.get(13)?,
        status: row.get(14)?,
        notes: row.get(15)?,
        allocated_extra_grosze: row.get(16)?,
        photo_count: row.get(17)?,
        first_photo_id: row.get(18)?,
        display_photo_id: row.get(32)?,
        product_image_path: row.get(19)?,
        created_at: row.get(20)?,
        updated_at: row.get(21)?,
        bl_value_grosze: row.get(22)?,
        bo_value_grosze: row.get(23)?,
        bl_min_value_grosze: row.get(24)?,
        bo_min_value_grosze: row.get(25)?,
        bl_max_value_grosze: row.get(26)?,
        bo_max_value_grosze: row.get(27)?,
        received_free: row.get::<_, i64>(28)? != 0,
        purchase_id: row.get(29)?,
        product_release_year: row.get(30)?,
        product_piece_count: row.get(31)?,
    })
}

pub fn mark_purchase_received_free(conn: &Connection, purchase_id: i64) -> Result<(), DbError> {
    conn.execute(
        "UPDATE inventory_items
         SET received_free = 1, purchase_price_grosze = 0, updated_at = datetime('now')
         WHERE id IN (SELECT inventory_item_id FROM purchase_items WHERE purchase_id = ?1)",
        [purchase_id],
    )?;
    conn.execute(
        "UPDATE purchase_items SET unit_cost_grosze = 0 WHERE purchase_id = ?1",
        [purchase_id],
    )?;
    crate::db::accounting::resync_purchase_snapshot(conn, purchase_id)
}

fn like_pattern(raw: &str) -> String {
    let escaped = raw
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::products::insert_product;
    use crate::db::Database;
    use crate::validation::{
        validate_inventory_create, validate_inventory_update, validate_product_input, ProductInput,
    };

    #[test]
    fn catalog_sku_candidates_match_bare_and_bl_suffix() {
        let keys = catalog_sku_candidates("SKU 75301");
        assert!(keys.iter().any(|s| s.eq_ignore_ascii_case("75301")));
        assert!(keys.iter().any(|s| s.eq_ignore_ascii_case("75301-1")));
        let from_bl = catalog_sku_candidates("75301-1");
        assert!(from_bl.iter().any(|s| s == "75301"));
    }

    fn seed_product(conn: &Connection, sku: &str) -> i64 {
        let validated = validate_product_input(&ProductInput {
            sku: sku.into(),
            name: "Test".into(),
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
        .unwrap();
        insert_product(conn, &validated).unwrap()
    }

    fn create_input(product_id: i64) -> ValidatedInventoryCreate {
        validate_inventory_create(&crate::validation::InventoryCreateInput {
            product_id,
            purchase_price_grosze: 10_000,
            purchase_date: Some("2024-05-01".into()),
            purchase_source: Some("Allegro".into()),
            condition_label: Some("Nowy".into()),
            market_value_grosze: 12_000,
            location_id: None,
            status: Some("IN_STOCK".into()),
            notes: None,
        })
        .unwrap()
    }

    #[test]
    fn allocates_sequential_numbers() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "75301");
            let first = allocate_instance_number(conn, product_id)?;
            assert_eq!(first, "75301.1");
            let id = insert_item(conn, &create_input(product_id), &first)?;
            assert!(id > 0);
            let second = allocate_instance_number(conn, product_id)?;
            assert_eq!(second, "75301.2");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn rejects_duplicate_instance_numbers() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "SW0001");
            insert_item(conn, &create_input(product_id), "SW0001.001")?;
            let err = insert_item(conn, &create_input(product_id), "SW0001.001").unwrap_err();
            match err {
                DbError::Sqlite(sqlite_err) => assert_eq!(
                    sqlite_err.sqlite_error_code(),
                    Some(rusqlite::ErrorCode::ConstraintViolation)
                ),
                other => panic!("{other:?}"),
            }
            Ok(())
        })
        .unwrap();
    }

    #[test]
    #[allow(unused_variables)]
    fn list_and_counts_work() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "75301");
            let number = allocate_instance_number(conn, product_id)?;
            let id = insert_item(conn, &create_input(product_id), &number)?;
            conn.execute(
                "UPDATE products SET bl_price_grosze = 13000, bo_price_grosze = 15000,
                        bl_max_price_grosze = 18000, bo_max_price_grosze = 19000
                 WHERE id = ?1",
                [product_id],
            )?;
            let listed = list_items(
                conn,
                &InventoryListQuery {
                    query: Some("75301".into()),
                    status: Some("IN_STOCK".into()),
                    product_id: None,
                    location_id: None,
                    product_type: None,
                    series: None,
                    condition_label: None,
                    has_photos: None,
                    sort_by: "instance_number".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert_eq!(listed.len(), 1);
            assert_eq!(listed[0].bl_value_grosze, Some(13_000));
            assert_eq!(listed[0].bo_value_grosze, Some(15_000));
            assert_eq!(listed[0].bl_max_value_grosze, Some(18_000));
            assert_eq!(listed[0].bo_max_value_grosze, Some(19_000));
            let counts = count_by_status(conn)?;
            assert_eq!(counts.in_stock, 1);
            conn.execute(
                "UPDATE inventory_items SET status = 'MISSING', instance_number = NULL WHERE id = ?1",
                [id],
            )?;
            let hidden = list_items(
                conn,
                &InventoryListQuery {
                    query: None,
                    status: None,
                    product_id: None,
                    location_id: None,
                    product_type: None,
                    series: None,
                    condition_label: None,
                    has_photos: None,
                    sort_by: "instance_number".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert!(hidden.is_empty());
            let missing = list_items(
                conn,
                &InventoryListQuery {
                    query: None,
                    status: Some("MISSING".into()),
                    product_id: None,
                    location_id: None,
                    product_type: None,
                    series: None,
                    condition_label: None,
                    has_photos: None,
                    sort_by: "instance_number".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert_eq!(missing.len(), 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn update_item_keeps_instance_number_and_records_market_history() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "75301");
            conn.execute("INSERT INTO locations (name) VALUES ('A')", [])?;
            let location_a = conn.last_insert_rowid();
            conn.execute("INSERT INTO locations (name) VALUES ('B')", [])?;
            let location_b = conn.last_insert_rowid();
            let mut input = create_input(product_id);
            input.location_id = Some(location_a);
            let number = allocate_instance_number(conn, product_id)?;
            let id = insert_item(conn, &input, &number)?;

            let updated = validate_inventory_update(&crate::validation::InventoryUpdateInput {
                purchase_price_grosze: 11_000,
                purchase_date: Some("2024-05-02".into()),
                purchase_source: Some("OLX".into()),
                condition_label: Some("Używany".into()),
                market_value_grosze: 15_000,
                location_id: Some(location_b),
                status: "RESERVED".into(),
                notes: Some("rysa".into()),
                received_free: false,
            })
            .unwrap();
            assert!(update_item(conn, id, &updated)?);

            let item = get_item(conn, id)?.expect("item");
            assert_eq!(item.instance_number, number);
            assert_eq!(item.purchase_price_grosze, 11_000);
            assert_eq!(item.condition_label.as_deref(), Some("Używany"));
            assert_eq!(item.market_value_grosze, 15_000);
            assert_eq!(item.location_id, Some(location_b));
            assert_eq!(item.status, "RESERVED");
            assert_eq!(item.notes.as_deref(), Some("rysa"));
            assert_eq!(item.allocated_extra_grosze, 0);

            let history = list_price_history_for_item(conn, id)?;
            assert_eq!(history.len(), 2);
            assert_eq!(history[0].market_value_grosze, 15_000);
            assert_eq!(history[1].market_value_grosze, 12_000);
            assert!(history.iter().all(|row| row.origin == "manual"));
            assert_eq!(price_origin(Some("BrickLink")), "market");
            assert_eq!(price_origin(Some("BrickOwl")), "market");
            assert_eq!(price_origin(Some("demo seed")), "demo");
            assert!(history.iter().all(|row| row.recorded_at.len() >= 10));
            assert!(history.iter().all(|row| row.note.is_some()));

            let by_product = list_price_history_for_product(conn, product_id)?;
            assert_eq!(by_product.len(), 2);
            assert!(by_product.iter().all(|row| row.product_sku == "75301"));
            let edit_note: String = conn.query_row(
                "SELECT note FROM stock_movements
                 WHERE inventory_item_id = ?1 AND movement_type = 'ADJUSTMENT'
                 ORDER BY id DESC LIMIT 1",
                [id],
                |row| row.get(0),
            )?;
            assert!(edit_note.contains("Edycja"));
            assert!(edit_note.contains("wycena"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn price_history_survives_reopen_without_extra_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("warehouse.sqlite");
        {
            let db = Database::open(&path).unwrap();
            db.with_conn(|conn| {
                let product_id = seed_product(conn, "10281");
                let number = allocate_instance_number(conn, product_id)?;
                insert_item(conn, &create_input(product_id), &number)?;
                Ok(())
            })
            .unwrap();
        }
        let db = Database::open(&path).unwrap();
        db.with_conn(|conn| {
            let rows = list_price_history_for_product(conn, 1)?;
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0].market_value_grosze, 12_000);
            assert_eq!(rows[0].origin, "manual");
            assert_ne!(rows[0].origin, "demo");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn photo_accepts_bmp_and_rejects_text() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "75301");
            let number = allocate_instance_number(conn, product_id)?;
            let id = insert_item(conn, &create_input(product_id), &number)?;
            let bmp = add_photo_from_bytes(conn, id, "box.bmp", b"BM\0\0")?;
            assert_eq!(bmp.mime_type, "image/bmp");
            let err = add_photo_from_bytes(conn, id, "note.txt", b"paragon").unwrap_err();
            assert!(err.to_string().contains("graficzne"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn catalog_copy_is_not_counted_as_item_photo() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "75478");
            crate::db::products::set_product_image_path(conn, "75478", "/tmp/grafiki/75478.jpg")?;
            let number = allocate_instance_number(conn, product_id)?;
            let id = insert_item(conn, &create_input(product_id), &number)?;
            add_photo_from_bytes(conn, id, "75478.jpg", &[0xFF, 0xD8, 0xFF, 0x00])?;
            add_photo_from_bytes(conn, id, "extra.jpg", &[0xFF, 0xD8, 0xFF, 0x01])?;
            let listed = list_items(
                conn,
                &InventoryListQuery {
                    query: Some("75478".into()),
                    status: None,
                    product_id: None,
                    location_id: None,
                    product_type: None,
                    series: None,
                    condition_label: None,
                    has_photos: None,
                    sort_by: "instance_number".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert_eq!(listed[0].photo_count, 1);
            let photos = list_photos(conn, id)?;
            assert_eq!(photos.len(), 1);
            assert_eq!(photos[0].file_name, "extra.jpg");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn display_photo_choice_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed_product(conn, "75301");
            let number = allocate_instance_number(conn, product_id)?;
            let id = insert_item(conn, &create_input(product_id), &number)?;
            let photo = add_photo_from_bytes(conn, id, "box.jpg", &[0xFF, 0xD8, 0xFF, 0x00])?;
            assert_eq!(get_item(conn, id)?.unwrap().display_photo_id, None);
            set_display_photo(conn, id, Some(photo.id))?;
            assert_eq!(get_item(conn, id)?.unwrap().display_photo_id, Some(photo.id));
            set_display_photo(conn, id, None)?;
            assert_eq!(get_item(conn, id)?.unwrap().display_photo_id, None);
            set_display_photo(conn, id, Some(photo.id))?;
            delete_photo(conn, photo.id)?;
            assert_eq!(get_item(conn, id)?.unwrap().display_photo_id, None);
            Ok(())
        })
        .unwrap();
    }
}
