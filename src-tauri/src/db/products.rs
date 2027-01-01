use super::DbError;
use crate::validation::ValidatedProduct;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Product {
    pub id: i64,
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub series: Option<String>,
    pub release_year: Option<i32>,
    pub piece_count: Option<i32>,
    pub image_path: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
    pub wanted: bool,
    pub wanted_price_grosze: Option<i64>,
    pub wanted_qty: i32,
    pub bl_price_grosze: Option<i64>,
    pub bl_price_fetched_at: Option<String>,
    pub bo_price_grosze: Option<i64>,
    pub bo_price_fetched_at: Option<String>,
    pub bl_min_price_grosze: Option<i64>,
    pub bo_min_price_grosze: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
    /// Wypełniane tylko na liście wishlist (w magazynie / sprzedane).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub in_warehouse_count: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sold_count: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct ProductListQuery {
    pub query: Option<String>,
    pub product_type: Option<String>,
    pub sort_by: String,
    pub sort_dir: String,
}

pub fn count_products(conn: &Connection) -> Result<i64, DbError> {
    let count = conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
    Ok(count)
}

pub fn get_product(conn: &Connection, id: i64) -> Result<Option<Product>, DbError> {
    let product = conn
        .query_row(
            "SELECT id, sku, name, product_type, series, release_year, piece_count,
                    image_path, description, notes, created_at, updated_at,
                    wanted, wanted_price_grosze, wanted_qty, bl_price_grosze, bl_price_fetched_at,
                    bo_price_grosze, bo_price_fetched_at, bl_min_price_grosze, bo_min_price_grosze
             FROM products WHERE id = ?1",
            [id],
            map_product,
        )
        .optional()?;
    Ok(product)
}

pub fn get_product_by_sku(conn: &Connection, sku: &str) -> Result<Option<Product>, DbError> {
    let product = conn
        .query_row(
            "SELECT id, sku, name, product_type, series, release_year, piece_count,
                    image_path, description, notes, created_at, updated_at,
                    wanted, wanted_price_grosze, wanted_qty, bl_price_grosze, bl_price_fetched_at,
                    bo_price_grosze, bo_price_fetched_at, bl_min_price_grosze, bo_min_price_grosze
             FROM products WHERE sku = ?1 COLLATE NOCASE",
            [sku],
            map_product,
        )
        .optional()?;
    Ok(product)
}

pub fn list_products(conn: &Connection, query: &ProductListQuery) -> Result<Vec<Product>, DbError> {
    let sort_by = match query.sort_by.as_str() {
        "name" => "name COLLATE NOCASE",
        "release_year" => "release_year",
        "product_type" => "product_type",
        "created_at" => "created_at",
        _ => "sku COLLATE NOCASE",
    };
    let sort_dir = if query.sort_dir.eq_ignore_ascii_case("desc") {
        "DESC"
    } else {
        "ASC"
    };

    let mut sql = String::from(
        "SELECT id, sku, name, product_type, series, release_year, piece_count,
                image_path, description, notes, created_at, updated_at,
                wanted, wanted_price_grosze, wanted_qty, bl_price_grosze, bl_price_fetched_at,
                bo_price_grosze, bo_price_fetched_at, bl_min_price_grosze, bo_min_price_grosze
         FROM products WHERE 1 = 1",
    );
    let mut values: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

    if let Some(raw) = query.query.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        sql.push_str(
            " AND (sku LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR IFNULL(series, '') LIKE ? ESCAPE '\\')",
        );
        let pattern = like_pattern(raw);
        values.push(Box::new(pattern.clone()));
        values.push(Box::new(pattern.clone()));
        values.push(Box::new(pattern));
    }

    if let Some(product_type) = query
        .product_type
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        sql.push_str(" AND product_type = ?");
        values.push(Box::new(product_type.to_uppercase()));
    }

    sql.push_str(&format!(" ORDER BY {sort_by} {sort_dir}, id ASC"));

    let mut stmt = conn.prepare(&sql)?;
    let params_refs: Vec<&dyn rusqlite::types::ToSql> = values.iter().map(|v| v.as_ref()).collect();
    let rows = stmt.query_map(params_refs.as_slice(), map_product)?;
    let mut products = Vec::new();
    for row in rows {
        products.push(row?);
    }
    Ok(products)
}

pub fn insert_product(conn: &Connection, product: &ValidatedProduct) -> Result<i64, DbError> {
    conn.execute(
        "INSERT INTO products (
            sku, name, product_type, series, release_year, piece_count,
            image_path, description, notes, wanted, wanted_price_grosze, wanted_qty
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            product.sku,
            product.name,
            product.product_type,
            product.series,
            product.release_year,
            product.piece_count,
            product.image_path,
            product.description,
            product.notes,
            i64::from(product.wanted),
            product.wanted_price_grosze,
            product.wanted_qty,
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn update_product(
    conn: &Connection,
    id: i64,
    product: &ValidatedProduct,
) -> Result<bool, DbError> {
    let changed = conn.execute(
        "UPDATE products SET
            sku = ?1,
            name = ?2,
            product_type = ?3,
            series = ?4,
            release_year = ?5,
            piece_count = ?6,
            image_path = ?7,
            description = ?8,
            notes = ?9,
            wanted_qty = ?10,
            updated_at = datetime('now')
         WHERE id = ?11",
        params![
            product.sku,
            product.name,
            product.product_type,
            product.series,
            product.release_year,
            product.piece_count,
            product.image_path,
            product.description,
            product.notes,
            product.wanted_qty,
            id,
        ],
    )?;
    if product.wanted {
        mark_wanted(conn, id, true, product.wanted_price_grosze)?;
    }
    Ok(changed > 0)
}

pub fn apply_catalog_meta(
    conn: &Connection,
    sku: &str,
    series: Option<&str>,
    name: Option<&str>,
    release_year: Option<i32>,
    piece_count: Option<i32>,
) -> Result<(), DbError> {
    let series = series.map(str::trim).filter(|v| !v.is_empty());
    let name = name.map(str::trim).filter(|v| !v.is_empty());
    conn.execute(
        "UPDATE products SET
            series = COALESCE(NULLIF(series, ''), ?1),
            name = CASE
                WHEN ?2 IS NOT NULL AND (name IS NULL OR name = '' OR name = sku) THEN ?2
                ELSE name
            END,
            release_year = COALESCE(release_year, ?3),
            piece_count = COALESCE(NULLIF(piece_count, 0), ?4),
            updated_at = datetime('now')
         WHERE sku = ?5",
        params![
            series,
            name,
            release_year,
            piece_count,
            crate::db::inventory::resolve_product_sku(conn, sku)?.unwrap_or_else(|| sku.to_string())
        ],
    )?;
    Ok(())
}

pub fn apply_figure_catalog(
    conn: &Connection,
    sku: &str,
    catalog_sku: &str,
    name: &str,
    series: Option<&str>,
    release_year: Option<i32>,
    piece_count: Option<i32>,
    image_path: Option<&str>,
) -> Result<(), DbError> {
    let renamed = rename_sku_if_free(conn, sku, catalog_sku)?;
    let write_sku = if renamed {
        catalog_sku.trim().to_string()
    } else {
        crate::db::inventory::resolve_product_sku(conn, sku)?.unwrap_or_else(|| sku.to_string())
    };
    let series = series.map(str::trim).filter(|v| !v.is_empty());
    let name = name.trim();
    conn.execute(
        "UPDATE products SET
            name = CASE WHEN ?1 != '' THEN ?1 ELSE name END,
            series = COALESCE(NULLIF(series, ''), ?2),
            release_year = COALESCE(release_year, ?3),
            piece_count = COALESCE(NULLIF(piece_count, 0), ?4),
            updated_at = datetime('now')
         WHERE sku = ?5",
        params![name, series, release_year, piece_count, write_sku],
    )?;
    if let Some(path) = image_path.map(str::trim).filter(|v| !v.is_empty()) {
        let _ = set_product_image_path(conn, &write_sku, path)?;
    }
    Ok(())
}

/// Katalog zwrócił inny numer. Zmiana tylko gdy ten numer nie jest zajęty.
pub fn rename_sku_if_free(conn: &Connection, from: &str, to: &str) -> Result<bool, DbError> {
    let from = crate::db::inventory::resolve_product_sku(conn, from)?
        .unwrap_or_else(|| from.trim().to_string());
    let to = to.trim();
    if to.is_empty() || from.eq_ignore_ascii_case(to) {
        return Ok(false);
    }
    if get_product_by_sku(conn, to)?.is_some() {
        return Ok(false);
    }
    let n = conn.execute(
        "UPDATE products SET sku = ?1, updated_at = datetime('now') WHERE sku = ?2",
        params![to, from],
    )?;
    Ok(n > 0)
}

pub fn set_product_image_path(conn: &Connection, sku: &str, path: &str) -> Result<bool, DbError> {
    let target = crate::db::inventory::resolve_product_sku(conn, sku)?.unwrap_or_else(|| sku.to_string());
    let n = conn.execute(
        "UPDATE products SET image_path = ?1, updated_at = datetime('now') WHERE sku = ?2",
        params![path, target],
    )?;
    Ok(n > 0)
}

/// Alert Wanted: flaga + opcjonalna cena docelowa zakupu.
pub fn mark_wanted(
    conn: &Connection,
    id: i64,
    wanted: bool,
    price_grosze: Option<i64>,
) -> Result<bool, DbError> {
    if let Some(price) = price_grosze {
        if price < 0 {
            return Err(DbError::Business("Cena Wanted nie może być ujemna".into()));
        }
    }
    let changed = conn.execute(
        "UPDATE products SET
            wanted = ?1,
            wanted_price_grosze = CASE
                WHEN ?1 = 0 THEN wanted_price_grosze
                WHEN ?2 IS NOT NULL THEN ?2
                ELSE wanted_price_grosze
            END,
            updated_at = datetime('now')
         WHERE id = ?3",
        params![i64::from(wanted), price_grosze, id],
    )?;
    Ok(changed > 0)
}

pub fn set_bl_price(
    conn: &Connection,
    id: i64,
    avg_grosze: Option<i64>,
    min_grosze: Option<i64>,
    max_grosze: Option<i64>,
) -> Result<bool, DbError> {
    if avg_grosze.is_none() && min_grosze.is_none() && max_grosze.is_none() {
        return Ok(false);
    }
    if avg_grosze.is_some_and(|v| v < 0)
        || min_grosze.is_some_and(|v| v < 0)
        || max_grosze.is_some_and(|v| v < 0)
    {
        return Err(DbError::Business("Cena BrickLink nie może być ujemna".into()));
    }
    let changed = conn.execute(
        "UPDATE products SET
            bl_price_grosze = COALESCE(?1, bl_price_grosze),
            bl_min_price_grosze = COALESCE(?2, bl_min_price_grosze),
            bl_max_price_grosze = COALESCE(?3, bl_max_price_grosze),
            bl_price_fetched_at = datetime('now'),
            updated_at = datetime('now')
         WHERE id = ?4",
        params![avg_grosze, min_grosze, max_grosze, id],
    )?;
    Ok(changed > 0)
}

pub fn set_bo_price(
    conn: &Connection,
    id: i64,
    avg_grosze: Option<i64>,
    min_grosze: Option<i64>,
    max_grosze: Option<i64>,
) -> Result<bool, DbError> {
    if avg_grosze.is_none() && min_grosze.is_none() && max_grosze.is_none() {
        return Ok(false);
    }
    if avg_grosze.is_some_and(|v| v < 0)
        || min_grosze.is_some_and(|v| v < 0)
        || max_grosze.is_some_and(|v| v < 0)
    {
        return Err(DbError::Business("Cena BrickOwl nie może być ujemna".into()));
    }
    let changed = conn.execute(
        "UPDATE products SET
            bo_price_grosze = COALESCE(?1, bo_price_grosze),
            bo_min_price_grosze = COALESCE(?2, bo_min_price_grosze),
            bo_max_price_grosze = COALESCE(?3, bo_max_price_grosze),
            bo_price_fetched_at = datetime('now'),
            updated_at = datetime('now')
         WHERE id = ?4",
        params![avg_grosze, min_grosze, max_grosze, id],
    )?;
    Ok(changed > 0)
}

/// Wanted = alert zakupu (flaga), także gdy produkt już jest na stanie.
pub fn list_wishlist(conn: &Connection) -> Result<Vec<Product>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.sku, p.name, p.product_type, p.series, p.release_year, p.piece_count,
                p.image_path, p.description, p.notes, p.created_at, p.updated_at,
                p.wanted, p.wanted_price_grosze, p.wanted_qty, p.bl_price_grosze, p.bl_price_fetched_at,
                p.bo_price_grosze, p.bo_price_fetched_at,
                p.bl_min_price_grosze, p.bo_min_price_grosze,
                IFNULL(c.in_wh, 0),
                IFNULL(c.sold, 0)
         FROM products p
         LEFT JOIN (
            SELECT product_id,
                   SUM(CASE WHEN status IN ('IN_STOCK', 'RESERVED') THEN 1 ELSE 0 END) AS in_wh,
                   SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) AS sold
            FROM inventory_items
            GROUP BY product_id
         ) c ON c.product_id = p.id
         WHERE p.wanted = 1
         ORDER BY p.sku COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Product {
            id: row.get(0)?,
            sku: row.get(1)?,
            name: row.get(2)?,
            product_type: row.get(3)?,
            series: row.get(4)?,
            release_year: row.get(5)?,
            piece_count: row.get(6)?,
            image_path: row.get(7)?,
            description: row.get(8)?,
            notes: row.get(9)?,
            created_at: row.get(10)?,
            updated_at: row.get(11)?,
            wanted: row.get::<_, i64>(12)? != 0,
            wanted_price_grosze: row.get(13)?,
            wanted_qty: row.get(14)?,
            bl_price_grosze: row.get(15)?,
            bl_price_fetched_at: row.get(16)?,
            bo_price_grosze: row.get(17)?,
            bo_price_fetched_at: row.get(18)?,
            bl_min_price_grosze: row.get(19)?,
            bo_min_price_grosze: row.get(20)?,
            in_warehouse_count: Some(row.get(21)?),
            sold_count: Some(row.get(22)?),
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn delete_product(conn: &Connection, id: i64) -> Result<DeleteOutcome, DbError> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM products WHERE id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Ok(DeleteOutcome::NotFound);
    }

    let linked: i64 = conn.query_row(
        "SELECT COUNT(*) FROM inventory_items WHERE product_id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if linked > 0 {
        return Ok(DeleteOutcome::HasInventory);
    }

    conn.execute("DELETE FROM products WHERE id = ?1", [id])?;
    Ok(DeleteOutcome::Deleted)
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeleteOutcome {
    Deleted,
    NotFound,
    HasInventory,
}

fn map_product(row: &rusqlite::Row<'_>) -> rusqlite::Result<Product> {
    Ok(Product {
        id: row.get(0)?,
        sku: row.get(1)?,
        name: row.get(2)?,
        product_type: row.get(3)?,
        series: row.get(4)?,
        release_year: row.get(5)?,
        piece_count: row.get(6)?,
        image_path: row.get(7)?,
        description: row.get(8)?,
        notes: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
        wanted: row.get::<_, i64>(12)? != 0,
        wanted_price_grosze: row.get(13)?,
        wanted_qty: row.get(14)?,
        bl_price_grosze: row.get(15)?,
        bl_price_fetched_at: row.get(16)?,
        bo_price_grosze: row.get(17)?,
        bo_price_fetched_at: row.get(18)?,
        bl_min_price_grosze: row.get(19)?,
        bo_min_price_grosze: row.get(20)?,
        in_warehouse_count: None,
        sold_count: None,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceCorrectionDoc {
    pub id: i64,
    pub doc_number: String,
    pub created_at: String,
    pub lines_json: String,
}

pub fn save_price_correction(conn: &Connection, lines_json: &str) -> Result<String, DbError> {
    if lines_json.trim().is_empty() || lines_json.trim() == "[]" {
        return Err(DbError::Business("Brak zmian cen".into()));
    }
    let lines: Vec<serde_json::Value> = serde_json::from_str(lines_json)
        .map_err(|err| DbError::Business(err.to_string()))?;
    let year = super::today_iso().get(0..4).unwrap_or("2026").to_string();
    let mut by_source: Vec<(String, Vec<serde_json::Value>)> = Vec::new();
    for line in lines {
        let source = line
            .get("source")
            .and_then(|v| v.as_str())
            .unwrap_or("BrickLink")
            .to_string();
        if let Some((_, group)) = by_source.iter_mut().find(|(name, _)| name == &source) {
            group.push(line);
        } else {
            by_source.push((source, vec![line]));
        }
    }
    let mut numbers = Vec::new();
    for (source, group) in by_source {
        let next: i64 = conn.query_row(
            "SELECT COUNT(*) FROM price_corrections
             WHERE doc_number LIKE ?1 OR doc_number LIKE ?2",
            params![format!("%/{year}"), format!("KC %/{year}")],
            |row| row.get(0),
        )?;
        let number = format!("{}/{}/{}/{}", next + 1, 0, source, year);
        let json = serde_json::to_string(&group).map_err(|err| DbError::Business(err.to_string()))?;
        conn.execute(
            "INSERT INTO price_corrections (doc_number, lines_json) VALUES (?1, ?2)",
            params![number, json],
        )?;
        numbers.push(number);
    }
    Ok(numbers.join(", "))
}

pub fn list_price_corrections(conn: &Connection) -> Result<Vec<PriceCorrectionDoc>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, doc_number, created_at, lines_json
         FROM price_corrections
         ORDER BY id DESC
         LIMIT 40",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(PriceCorrectionDoc {
            id: row.get(0)?,
            doc_number: row.get(1)?,
            created_at: row.get(2)?,
            lines_json: row.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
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
    use crate::db::Database;
    use crate::validation::{validate_product_input, ProductInput};

    fn validated(sku: &str, name: &str, product_type: &str) -> ValidatedProduct {
        validate_product_input(&ProductInput {
            sku: sku.into(),
            name: name.into(),
            product_type: product_type.into(),
            series: Some("Star Wars".into()),
            release_year: Some(2021),
            piece_count: Some(100),
            image_path: None,
            description: None,
            notes: None,
            wanted: false,
            wanted_price_grosze: None,
            wanted_qty: None,
        })
        .unwrap()
    }

    #[test]
    fn create_list_and_reject_duplicate_sku() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let id = insert_product(conn, &validated("75301", "X-Wing", "SET"))?;
            assert!(id > 0);
            let listed = list_products(
                conn,
                &ProductListQuery {
                    query: Some("x-wing".into()),
                    product_type: Some("SET".into()),
                    sort_by: "sku".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert_eq!(listed.len(), 1);
            assert_eq!(listed[0].sku, "75301");

            let fig_id = insert_product(conn, &validated("sw1426", "Scout Trooper", "FIGURE"))?;
            assert!(fig_id > 0);
            let figures = list_products(
                conn,
                &ProductListQuery {
                    query: None,
                    product_type: Some("FIGURE".into()),
                    sort_by: "sku".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert_eq!(figures.len(), 1);
            assert_eq!(figures[0].sku, "sw1426");

            let part_id = insert_product(conn, &validated("3001", "Brick 2x4", "PART"))?;
            assert!(part_id > 0);
            let parts = list_products(
                conn,
                &ProductListQuery {
                    query: None,
                    product_type: Some("PART".into()),
                    sort_by: "sku".into(),
                    sort_dir: "asc".into(),
                },
            )?;
            assert_eq!(parts.len(), 1);
            assert_eq!(parts[0].sku, "3001");

            let err = insert_product(conn, &validated("75301", "Dup", "SET")).unwrap_err();
            match err {
                DbError::Sqlite(sqlite_err) => {
                    assert_eq!(
                        sqlite_err.sqlite_error_code(),
                        Some(rusqlite::ErrorCode::ConstraintViolation)
                    );
                }
                other => panic!("unexpected {other:?}"),
            }
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn delete_blocked_when_inventory_exists() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let id = insert_product(conn, &validated("SW0001", "Trooper", "FIGURE"))?;
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (?1, 'SW0001.001', 500)",
                [id],
            )?;
            assert_eq!(delete_product(conn, id)?, DeleteOutcome::HasInventory);
            assert_eq!(count_products(conn)?, 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn wanted_alert_stays_with_stock_and_lists_only_flagged() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let stockless = insert_product(conn, &validated("111", "A", "SET"))?;
            let flagged = insert_product(conn, &validated("222", "B", "SET"))?;
            mark_wanted(conn, flagged, true, Some(12_345))?;
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (?1, '222.001', 500)",
                [flagged],
            )?;

            let listed = list_wishlist(conn)?;
            assert_eq!(listed.len(), 1);
            assert_eq!(listed[0].id, flagged);
            assert!(listed[0].wanted);
            assert_eq!(listed[0].wanted_price_grosze, Some(12_345));
            assert_eq!(listed[0].wanted_qty, 1);
            assert_eq!(listed[0].in_warehouse_count, Some(1));

            mark_wanted(conn, flagged, false, None)?;
            assert!(list_wishlist(conn)?.is_empty());
            let still = get_product(conn, stockless)?.expect("product");
            assert!(!still.wanted);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn stores_sold_max_from_price_guide() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            insert_product(conn, &validated("75192", "Falcon", "SET"))?;
            let product = get_product_by_sku(conn, "75192")?.expect("product");
            set_bl_price(conn, product.id, Some(12_000), Some(9_000), Some(18_000))?;
            set_bo_price(conn, product.id, Some(11_000), Some(8_000), Some(17_000))?;
            let max_bl: Option<i64> = conn.query_row(
                "SELECT bl_max_price_grosze FROM products WHERE id = ?1",
                [product.id],
                |row| row.get(0),
            )?;
            let max_bo: Option<i64> = conn.query_row(
                "SELECT bo_max_price_grosze FROM products WHERE id = ?1",
                [product.id],
                |row| row.get(0),
            )?;
            assert_eq!(max_bl, Some(18_000));
            assert_eq!(max_bo, Some(17_000));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn apply_catalog_meta_replaces_zero_piece_count() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let mut input = validated("75478", "Y-Wing", "SET");
            input.piece_count = Some(0);
            insert_product(conn, &input)?;
            apply_catalog_meta(conn, "75478", None, None, None, Some(676))?;
            let product = get_product_by_sku(conn, "75478")?.expect("product");
            assert_eq!(product.piece_count, Some(676));
            Ok(())
        })
        .unwrap();
    }
}
