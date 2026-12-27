use super::inventory::{allocate_instance_number, insert_item};
use super::list_mode::ListMode;
use super::products::{self, get_product_by_sku};
use super::DbError;
use crate::validation::{ValidatedInventoryCreate, ValidatedProduct};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Cursor;
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub rows_read: i64,
    pub products_created: i64,
    pub products_updated: i64,
    pub items_created: i64,
    pub wishlist_rows: i64,
    pub skipped_rows: i64,
    pub purchase_id: Option<i64>,
    pub created_product_ids: Vec<i64>,
    pub imported_sets: Vec<ImportSetJob>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSetJob {
    pub sku: String,
    pub quantity: i64,
    pub wanted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub path: String,
    pub rows: Vec<ImportPreviewRow>,
    pub owned_rows: i64,
    pub wishlist_rows: i64,
    pub skipped_rows: i64,
    pub items_to_create: i64,
    pub total_cost_grosze: i64,
    #[serde(default)]
    pub already_imported: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreviewRow {
    pub sku: String,
    pub name: String,
    pub series: Option<String>,
    pub row_type: String,
    pub sealed_qty: i64,
    pub built_qty: i64,
    pub qty: i64,
    pub total_price_grosze: i64,
    pub unit_price_grosze: i64,
    pub purchase_date: Option<String>,
    pub store: Option<String>,
    pub product_exists: bool,
    pub action: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoImportResult {
    pub purchase_id: Option<i64>,
    pub items_removed: i64,
    pub products_removed: i64,
}

#[derive(Debug, serde::Deserialize)]
struct KlockoRow {
    #[serde(default, alias = "Set Number", alias = "set_num")]
    set_number: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    theme: String,
    #[serde(default, rename = "type")]
    row_type: String,
    #[serde(default)]
    purchase_price: String,
    #[serde(default)]
    purchase_date: String,
    #[serde(default)]
    store: String,
    #[serde(default)]
    sealed: String,
    #[serde(default)]
    built: String,
    #[serde(default)]
    sealed_qty: String,
    #[serde(default)]
    built_qty: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    labels: String,
}

#[derive(Debug, Clone)]
struct ParsedRow {
    sku: String,
    name: String,
    theme: Option<String>,
    row_type: String,
    sealed_qty: i64,
    built_qty: i64,
    qty: i64,
    total_price_grosze: i64,
    purchase_date: Option<String>,
    store: Option<String>,
    notes: Option<String>,
    skipped: bool,
}

pub fn preview_klockoradar_csv(
    conn: &Connection,
    path: &Path,
    mode: ListMode,
) -> Result<ImportPreview, DbError> {
    let parsed = parse_csv_file(path)?;
    let mut rows = Vec::with_capacity(parsed.len());
    let mut owned_rows = 0i64;
    let mut wishlist_rows = 0i64;
    let mut skipped_rows = 0i64;
    let mut items_to_create = 0i64;
    let mut total_cost_grosze = 0i64;

    for row in parsed {
        if row.skipped {
            skipped_rows += 1;
            rows.push(ImportPreviewRow {
                sku: row.sku,
                name: row.name,
                series: row.theme,
                row_type: "skipped".into(),
                sealed_qty: 0,
                built_qty: 0,
                qty: 0,
                total_price_grosze: 0,
                unit_price_grosze: 0,
                purchase_date: None,
                store: None,
                product_exists: false,
                action: "pominięte".into(),
            });
            continue;
        }

        let product_exists = get_product_by_sku(conn, &row.sku)?.is_some();
        let unit = if row.qty > 0 {
            row.total_price_grosze / row.qty
        } else {
            0
        };

        if row.row_type == "wishlist" {
            if !mode.include_wanted() {
                skipped_rows += 1;
                rows.push(ImportPreviewRow {
                    sku: row.sku,
                    name: row.name,
                    series: row.theme,
                    row_type: "skipped".into(),
                    sealed_qty: 0,
                    built_qty: 0,
                    qty: 0,
                    total_price_grosze: 0,
                    unit_price_grosze: 0,
                    purchase_date: None,
                    store: None,
                    product_exists,
                    action: "pominięte (tryb magazyn)".into(),
                });
                continue;
            }
            wishlist_rows += 1;
            rows.push(ImportPreviewRow {
                sku: row.sku,
                name: row.name,
                series: row.theme,
                row_type: "wishlist".into(),
                sealed_qty: row.sealed_qty,
                built_qty: row.built_qty,
                qty: 0,
                total_price_grosze: 0,
                unit_price_grosze: 0,
                purchase_date: row.purchase_date,
                store: row.store,
                product_exists,
                action: "wishlist".into(),
            });
            continue;
        }

        if !mode.include_stock() {
            skipped_rows += 1;
            rows.push(ImportPreviewRow {
                sku: row.sku,
                name: row.name,
                series: row.theme,
                row_type: "skipped".into(),
                sealed_qty: 0,
                built_qty: 0,
                qty: 0,
                total_price_grosze: 0,
                unit_price_grosze: 0,
                purchase_date: None,
                store: None,
                product_exists,
                action: "pominięte (tryb wanted)".into(),
            });
            continue;
        }

        owned_rows += 1;
        items_to_create += row.qty;
        total_cost_grosze += row.total_price_grosze;
        rows.push(ImportPreviewRow {
            sku: row.sku,
            name: row.name,
            series: row.theme,
            row_type: "owned".into(),
            sealed_qty: row.sealed_qty,
            built_qty: row.built_qty,
            qty: row.qty,
            total_price_grosze: row.total_price_grosze,
            unit_price_grosze: unit,
            purchase_date: row.purchase_date,
            store: row.store,
            product_exists,
            action: "magazyn".into(),
        });
    }

    Ok(with_already_imported(
        conn,
        path,
        ImportPreview {
            path: path.display().to_string(),
            rows,
            owned_rows,
            wishlist_rows,
            skipped_rows,
            items_to_create,
            total_cost_grosze,
            already_imported: false,
        },
    ))
}

pub fn file_content_hash(path: &Path) -> Result<String, DbError> {
    let bytes = std::fs::read(path)?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(hex::encode(hasher.finalize()))
}

pub fn import_hash_known(conn: &Connection, hash: &str) -> Result<bool, DbError> {
    let raw = super::settings::get_setting(conn, super::settings::IMPORT_HASHES_KEY)?
        .unwrap_or_else(|| "[]".into());
    let hashes: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    Ok(hashes.iter().any(|item| item == hash))
}

pub fn remember_import_hash(conn: &Connection, path: &Path) -> Result<String, DbError> {
    let hash = file_content_hash(path)?;
    let raw = super::settings::get_setting(conn, super::settings::IMPORT_HASHES_KEY)?
        .unwrap_or_else(|| "[]".into());
    let mut hashes: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    if !hashes.iter().any(|item| item == &hash) {
        hashes.push(hash.clone());
        if hashes.len() > 200 {
            let skip = hashes.len() - 200;
            hashes.drain(0..skip);
        }
        super::settings::set_setting(
            conn,
            super::settings::IMPORT_HASHES_KEY,
            &serde_json::to_string(&hashes).unwrap_or_else(|_| "[]".into()),
        )?;
    }
    Ok(hash)
}

fn sync_import_hashes(conn: &Connection) -> Result<(), DbError> {
    let mut stmt = conn.prepare(
        "SELECT notes FROM purchases WHERE notes LIKE '%FILE_HASH:%'",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, Option<String>>(0))?;
    let mut keep = std::collections::HashSet::new();
    for row in rows {
        if let Some(hash) = parse_file_hash(row?.as_deref()) {
            keep.insert(hash);
        }
    }
    drop(stmt);
    let raw = super::settings::get_setting(conn, super::settings::IMPORT_HASHES_KEY)?
        .unwrap_or_else(|| "[]".into());
    let hashes: Vec<String> = serde_json::from_str(&raw).unwrap_or_default();
    let next: Vec<String> = hashes.into_iter().filter(|hash| keep.contains(hash)).collect();
    super::settings::set_setting(
        conn,
        super::settings::IMPORT_HASHES_KEY,
        &serde_json::to_string(&next).unwrap_or_else(|_| "[]".into()),
    )
}

fn parse_file_hash(notes: Option<&str>) -> Option<String> {
    let notes = notes?;
    notes
        .lines()
        .find(|line| line.starts_with("FILE_HASH:"))
        .map(|line| line.trim_start_matches("FILE_HASH:").trim().to_string())
        .filter(|h| !h.is_empty())
}

pub fn with_already_imported(
    conn: &Connection,
    path: &Path,
    mut preview: ImportPreview,
) -> ImportPreview {
    if let Ok(hash) = file_content_hash(path) {
        preview.already_imported = import_hash_known(conn, &hash).unwrap_or(false);
    }
    preview
}

pub fn import_klockoradar_csv(
    conn: &Connection,
    path: &Path,
    location_id: Option<i64>,
    mode: ListMode,
) -> Result<ImportResult, DbError> {
    let location_id = if mode.wanted_only() {
        None
    } else {
        let id = location_id.filter(|id| *id > 0).ok_or_else(|| {
            DbError::Business("Wybierz magazyn docelowy przed importem CSV".into())
        })?;
        let exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM locations WHERE id = ?1",
            [id],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Err(DbError::Business(format!(
                "Nie znaleziono magazynu #{id}"
            )));
        }
        Some(id)
    };

    let parsed = parse_csv_file(path)?;
    let tx = conn.unchecked_transaction()?;
    let mut result = ImportResult {
        rows_read: 0,
        products_created: 0,
        products_updated: 0,
        items_created: 0,
        wishlist_rows: 0,
        skipped_rows: 0,
        purchase_id: None,
        created_product_ids: Vec::new(),
        imported_sets: Vec::new(),
    };

    let mut created_item_ids: Vec<(i64, i64, i64)> = Vec::new();
    let mut purchase_date: Option<String> = None;
    let mut purchase_vendor: Option<String> = None;

    for row in parsed {
        result.rows_read += 1;
        if row.skipped {
            result.skipped_rows += 1;
            continue;
        }

        let is_wishlist = row.row_type == "wishlist";
        if is_wishlist && !mode.include_wanted() {
            result.skipped_rows += 1;
            continue;
        }
        if !is_wishlist && !mode.include_stock() {
            result.skipped_rows += 1;
            continue;
        }

        result.imported_sets.push(ImportSetJob {
            sku: row.sku.clone(),
            quantity: row.qty.max(1),
            wanted: is_wishlist,
        });

        let product_id = upsert_product(
            &tx,
            &row.sku,
            &row.name,
            row.theme.as_deref(),
            if is_wishlist { None } else { row.notes.as_deref() },
            &mut result,
        )?;

        if is_wishlist {
            products::mark_wanted(&tx, product_id, true, None)?;
            result.wishlist_rows += 1;
            continue;
        }

        let unit_costs = split_grosze(row.total_price_grosze, row.qty);
        if purchase_date.is_none() {
            purchase_date = row.purchase_date.clone();
        }
        if purchase_vendor.is_none() {
            purchase_vendor = row.store.clone();
        }

        let mut cost_idx = 0usize;
        for _ in 0..row.sealed_qty {
            let id = create_owned_item(
                &tx,
                product_id,
                unit_costs[cost_idx],
                row.purchase_date.as_deref(),
                row.store.as_deref(),
                Some("Sealed"),
                row.notes.as_deref(),
                location_id,
            )?;
            created_item_ids.push((product_id, id, unit_costs[cost_idx]));
            cost_idx += 1;
            result.items_created += 1;
        }
        let built_count = if row.sealed_qty == 0 && row.built_qty == 0 {
            1
        } else {
            row.built_qty
        };
        for _ in 0..built_count {
            let id = create_owned_item(
                &tx,
                product_id,
                unit_costs[cost_idx],
                row.purchase_date.as_deref(),
                row.store.as_deref(),
                Some("Complete"),
                row.notes.as_deref(),
                location_id,
            )?;
            created_item_ids.push((product_id, id, unit_costs[cost_idx]));
            cost_idx += 1;
            result.items_created += 1;
        }
    }

    // Zawsze zapisujemy zakup IMPORT-CSV (także wishlist-only), z listą nowych produktów.
    let file_hash = file_content_hash(path).ok();
    if result.rows_read > result.skipped_rows {
        let purchase_date = purchase_date.unwrap_or_else(|| "1970-01-01".into());
        let order_number =
            crate::db::allocate_doc_number_at(&tx, "CSV", &crate::db::today_iso(), location_id)?;
        let notes = format_import_notes(&result.created_product_ids, file_hash.as_deref());
        tx.execute(
            "INSERT INTO purchases (vendor, purchase_date, order_number, extra_costs_grosze, notes)
             VALUES (?1, ?2, ?3, 0, ?4)",
            params![purchase_vendor, purchase_date, order_number, notes],
        )?;
        let purchase_id = tx.last_insert_rowid();
        result.purchase_id = Some(purchase_id);
        for (product_id, inventory_item_id, unit_cost) in &created_item_ids {
            tx.execute(
                "INSERT INTO purchase_items (
                    purchase_id, product_id, inventory_item_id, unit_cost_grosze
                 ) VALUES (?1, ?2, ?3, ?4)",
                params![purchase_id, product_id, inventory_item_id, unit_cost],
            )?;
            tx.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, to_status,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'PURCHASE', 'IN_STOCK', 'purchase', ?2, ?3)",
                params![
                    inventory_item_id,
                    purchase_id,
                    format!("Import CSV → zakup #{purchase_id}")
                ],
            )?;
        }
    }

    tx.commit()?;
    let _ = remember_import_hash(conn, path);
    Ok(result)
}

pub fn is_import_order(order_number: &str) -> bool {
    let value = order_number.trim().to_ascii_uppercase();
    value.starts_with("IMPORT-") || value.starts_with("CSV ") || value.starts_with("XML ")
}

pub fn undo_csv_import(
    conn: &Connection,
    purchase_id: i64,
) -> Result<UndoImportResult, DbError> {
    let tx = conn.unchecked_transaction()?;
    let mut items_removed = 0i64;

    let meta: Option<(String, Option<String>)> = tx
        .query_row(
            "SELECT order_number, notes FROM purchases WHERE id = ?1",
            [purchase_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((order_number, notes)) = meta else {
        return Err(DbError::Business(format!(
            "Brak zakupu importu #{purchase_id}"
        )));
    };
    if !is_import_order(&order_number) {
        return Err(DbError::Business(
            "Cofnięcie tylko dla zakupów z importu".into(),
        ));
    }

    let mut product_ids = parse_product_ids(notes.as_deref());
    let mut stmt = tx.prepare(
        "SELECT pi.inventory_item_id, pi.product_id, i.status
         FROM purchase_items pi
         JOIN inventory_items i ON i.id = pi.inventory_item_id
         WHERE pi.purchase_id = ?1",
    )?;
    let rows = stmt.query_map([purchase_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
        ))
    })?;
    let mut item_ids = Vec::new();
    for row in rows {
        let (id, product_id, status) = row?;
        if status == "SOLD" {
            return Err(DbError::Business(
                "Nie można cofnąć: część egzemplarzy już sprzedana".into(),
            ));
        }
        item_ids.push(id);
        if !product_ids.contains(&product_id) {
            product_ids.push(product_id);
        }
    }
    drop(stmt);

    for item_id in &item_ids {
        tx.execute(
            "DELETE FROM stock_movements WHERE inventory_item_id = ?1",
            [item_id],
        )?;
        tx.execute(
            "DELETE FROM price_history WHERE inventory_item_id = ?1",
            [item_id],
        )?;
    }
    tx.execute(
        "DELETE FROM purchase_items WHERE purchase_id = ?1",
        [purchase_id],
    )?;
    for item_id in &item_ids {
        tx.execute("DELETE FROM inventory_items WHERE id = ?1", [item_id])?;
        items_removed += 1;
    }
    tx.execute("DELETE FROM purchases WHERE id = ?1", [purchase_id])?;

    let mut products_removed = 0i64;
    for product_id in product_ids {
        let remaining: i64 = tx.query_row(
            "SELECT COUNT(*) FROM inventory_items WHERE product_id = ?1",
            [product_id],
            |row| row.get(0),
        )?;
        if remaining > 0 {
            continue;
        }
        let purchase_refs: i64 = tx.query_row(
            "SELECT COUNT(*) FROM purchase_items WHERE product_id = ?1",
            [product_id],
            |row| row.get(0),
        )?;
        if purchase_refs > 0 {
            continue;
        }
        let changed = tx.execute("DELETE FROM products WHERE id = ?1", [product_id])?;
        if changed > 0 {
            products_removed += 1;
        }
    }

    // Zostaw tylko hashe, które nadal są w notatkach jakiegoś importu.
    // Stary import bez FILE_HASH: po usunięciu hash znika i nie ma „już importowane”.
    let _ = sync_import_hashes(&tx);

    tx.commit()?;
    Ok(UndoImportResult {
        purchase_id: Some(purchase_id),
        items_removed,
        products_removed,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub rows_written: i64,
    pub owned_rows: i64,
    pub wishlist_rows: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CsvImportSummary {
    pub purchase_id: i64,
    pub order_number: String,
    pub purchase_date: String,
    pub items_count: i64,
    pub created_products_count: i64,
}

pub fn list_csv_imports(conn: &Connection) -> Result<Vec<CsvImportSummary>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.order_number, p.purchase_date, p.notes,
                (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id)
         FROM purchases p
         WHERE (p.order_number LIKE 'IMPORT-%' OR p.order_number LIKE 'CSV %' OR p.order_number LIKE 'XML %')
         ORDER BY p.id DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        let notes: Option<String> = row.get(3)?;
        let created = parse_product_ids(notes.as_deref()).len() as i64;
        Ok(CsvImportSummary {
            purchase_id: row.get(0)?,
            order_number: row.get(1)?,
            purchase_date: row.get(2)?,
            items_count: row.get(4)?,
            created_products_count: created,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn export_klockoradar_csv(
    conn: &Connection,
    path: &Path,
    mode: ListMode,
) -> Result<ExportResult, DbError> {
    let mut writer = csv::WriterBuilder::new()
        .quote_style(csv::QuoteStyle::Necessary)
        .from_path(path)
        .map_err(|err| DbError::Business(format!("CSV zapis: {err}")))?;

    writer
        .write_record([
            "set_number",
            "name",
            "theme",
            "type",
            "purchase_price",
            "purchase_date",
            "store",
            "built",
            "sealed",
            "sealed_qty",
            "built_qty",
            "notes",
            "labels",
        ])
        .map_err(|err| DbError::Business(format!("CSV: {err}")))?;

    let mut stmt = conn.prepare(
        "SELECT p.id, p.sku, p.name, COALESCE(p.series, ''), COALESCE(p.notes, ''), p.wanted
         FROM products p
         ORDER BY p.sku COLLATE NOCASE ASC",
    )?;
    let products = stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, i64>(5)? != 0,
        ))
    })?;

    let mut rows_written = 0i64;
    let mut owned_rows = 0i64;
    let mut wishlist_rows = 0i64;

    for product in products {
        let (product_id, sku, name, theme, notes, wanted) = product?;
        let mut item_stmt = conn.prepare(
            "SELECT purchase_price_grosze, purchase_date, purchase_source, condition_label
             FROM inventory_items
             WHERE product_id = ?1 AND status IN ('IN_STOCK', 'RESERVED')
             ORDER BY id ASC",
        )?;
        let items = item_stmt.query_map([product_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?;

        let mut sealed_qty = 0i64;
        let mut built_qty = 0i64;
        let mut total_price = 0i64;
        let mut purchase_date: Option<String> = None;
        let mut store: Option<String> = None;

        for item in items {
            let (price, date, source, condition) = item?;
            total_price += price;
            let sealed = condition
                .as_deref()
                .map(|c| {
                    let lower = c.to_ascii_lowercase();
                    lower.contains("zafoli")
                        || lower.contains("sealed")
                        || lower == "sealed"
                        || lower == "nowy"
                        || lower == "new"
                        || lower == "n"
                })
                .unwrap_or(false);
            if sealed {
                sealed_qty += 1;
            } else {
                built_qty += 1;
            }
            if purchase_date.is_none() {
                purchase_date = date;
            }
            if store.is_none() {
                store = source;
            }
        }

        let active = sealed_qty + built_qty;
        if active > 0 && mode.include_stock() {
            writer
                .write_record([
                    sku.as_str(),
                    name.as_str(),
                    theme.as_str(),
                    "owned",
                    &format_price(total_price),
                    purchase_date.as_deref().unwrap_or(""),
                    store.as_deref().unwrap_or(""),
                    if built_qty > 0 { "1" } else { "0" },
                    if sealed_qty > 0 { "1" } else { "0" },
                    &sealed_qty.to_string(),
                    &built_qty.to_string(),
                    notes.as_str(),
                    "",
                ])
                .map_err(|err| DbError::Business(format!("CSV: {err}")))?;
            owned_rows += 1;
            rows_written += 1;
        }
        if wanted && mode.include_wanted() {
            writer
                .write_record([
                    sku.as_str(),
                    name.as_str(),
                    theme.as_str(),
                    "wishlist",
                    "",
                    "",
                    "",
                    "0",
                    "0",
                    "0",
                    "0",
                    notes.as_str(),
                    "",
                ])
                .map_err(|err| DbError::Business(format!("CSV: {err}")))?;
            wishlist_rows += 1;
            rows_written += 1;
        }
    }

    writer
        .flush()
        .map_err(|err| DbError::Business(format!("CSV flush: {err}")))?;

    Ok(ExportResult {
        path: path.display().to_string(),
        rows_written,
        owned_rows,
        wishlist_rows,
    })
}

fn format_import_notes(created_product_ids: &[i64], file_hash: Option<&str>) -> String {
    let ids = created_product_ids
        .iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let mut notes = format!("Import CSV KlockoRadar\nPRODUCT_IDS:{ids}");
    if let Some(hash) = file_hash.map(str::trim).filter(|h| !h.is_empty()) {
        notes.push_str("\nFILE_HASH:");
        notes.push_str(hash);
    }
    notes
}

fn parse_product_ids(notes: Option<&str>) -> Vec<i64> {
    let Some(notes) = notes else {
        return Vec::new();
    };
    let Some(line) = notes.lines().find(|line| line.starts_with("PRODUCT_IDS:")) else {
        return Vec::new();
    };
    line.trim_start_matches("PRODUCT_IDS:")
        .split(',')
        .filter_map(|part| part.trim().parse::<i64>().ok())
        .filter(|id| *id > 0)
        .collect()
}

fn format_price(grosze: i64) -> String {
    let sign = if grosze < 0 { "-" } else { "" };
    let abs = grosze.abs();
    format!("{sign}{}.{:02}", abs / 100, abs % 100)
}

fn parse_csv_file(path: &Path) -> Result<Vec<ParsedRow>, DbError> {
    let bytes = std::fs::read(path).map_err(DbError::Io)?;
    let bytes = strip_utf8_bom(bytes);
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_reader(Cursor::new(bytes));

    let mut out = Vec::new();
    for row in reader.deserialize::<KlockoRow>() {
        let row = row.map_err(|err| DbError::Business(format!("CSV wiersz: {err}")))?;
        out.push(parse_row(row)?);
    }
    Ok(out)
}

fn parse_row(row: KlockoRow) -> Result<ParsedRow, DbError> {
    let sku = row.set_number.trim().to_string();
    let name = row.name.trim().to_string();
    if sku.is_empty() || name.is_empty() {
        return Ok(ParsedRow {
            sku,
            name,
            theme: None,
            row_type: "skipped".into(),
            sealed_qty: 0,
            built_qty: 0,
            qty: 0,
            total_price_grosze: 0,
            purchase_date: None,
            store: None,
            notes: None,
            skipped: true,
        });
    }

    let row_type = row.row_type.trim().to_ascii_lowercase();
    if row_type != "owned" && row_type != "wishlist" {
        return Ok(ParsedRow {
            sku,
            name,
            theme: empty_opt(&row.theme),
            row_type: "skipped".into(),
            sealed_qty: 0,
            built_qty: 0,
            qty: 0,
            total_price_grosze: 0,
            purchase_date: None,
            store: None,
            notes: None,
            skipped: true,
        });
    }

    let mut sealed_qty = parse_qty(&row.sealed_qty)?;
    let mut built_qty = parse_qty(&row.built_qty)?;
    if sealed_qty == 0 {
        sealed_qty = parse_qty(&row.sealed)?;
    }
    if built_qty == 0 {
        built_qty = parse_qty(&row.built)?;
    }
    let mut qty = sealed_qty + built_qty;
    if row_type == "owned" && qty == 0 {
        qty = 1;
    }
    let total_price_grosze = if row_type == "owned" {
        parse_price_grosze(&row.purchase_price)?
    } else {
        0
    };

    Ok(ParsedRow {
        sku,
        name,
        theme: empty_opt(&row.theme),
        row_type,
        sealed_qty,
        built_qty,
        qty,
        total_price_grosze,
        purchase_date: normalize_date(&row.purchase_date),
        store: empty_opt(&row.store),
        notes: compose_notes(&row),
        skipped: false,
    })
}

fn upsert_product(
    conn: &Connection,
    sku: &str,
    name: &str,
    series: Option<&str>,
    notes: Option<&str>,
    result: &mut ImportResult,
) -> Result<i64, DbError> {
    if let Some(existing) = get_product_by_sku(conn, sku)? {
        let validated = ValidatedProduct {
            sku: sku.to_string(),
            name: name.to_string(),
            product_type: existing.product_type.clone(),
            series: series.map(str::to_string).or(existing.series.clone()),
            release_year: existing.release_year,
            piece_count: existing.piece_count,
            image_path: existing.image_path.clone(),
            description: existing.description.clone(),
            notes: notes.map(str::to_string).or(existing.notes.clone()),
            wanted: existing.wanted,
            wanted_price_grosze: existing.wanted_price_grosze,
            wanted_qty: existing.wanted_qty,
        };
        products::update_product(conn, existing.id, &validated)?;
        result.products_updated += 1;
        Ok(existing.id)
    } else {
        let validated = ValidatedProduct {
            sku: sku.to_string(),
            name: name.to_string(),
            product_type: "SET".into(),
            series: series.map(str::to_string),
            release_year: None,
            piece_count: None,
            image_path: None,
            description: None,
            notes: notes.map(str::to_string),
            wanted: false,
            wanted_price_grosze: None,
            wanted_qty: 1,
        };
        let id = products::insert_product(conn, &validated)?;
        result.products_created += 1;
        result.created_product_ids.push(id);
        Ok(id)
    }
}

fn strip_utf8_bom(mut bytes: Vec<u8>) -> Vec<u8> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(0..3);
    }
    bytes
}

fn create_owned_item(
    conn: &Connection,
    product_id: i64,
    unit_cost: i64,
    purchase_date: Option<&str>,
    purchase_source: Option<&str>,
    condition_label: Option<&str>,
    notes: Option<&str>,
    location_id: Option<i64>,
) -> Result<i64, DbError> {
    let instance_number = allocate_instance_number(conn, product_id)?;
    let input = ValidatedInventoryCreate {
        product_id,
        purchase_price_grosze: unit_cost,
        purchase_date: purchase_date.map(str::to_string),
        purchase_source: purchase_source.map(str::to_string),
        condition_label: condition_label.map(str::to_string),
        market_value_grosze: unit_cost,
        location_id,
        status: "IN_STOCK".into(),
        notes: notes.map(str::to_string),
        allocated_extra_grosze: 0,
    };
    insert_item(conn, &input, &instance_number)
}

pub struct MinifigToInsert {
    pub sku: String,
    pub name: String,
    pub quantity: i32,
    pub rebrickable_sku: Option<String>,
}

pub fn insert_minifigs_for_set(
    conn: &Connection,
    set_sku: &str,
    figs: &[MinifigToInsert],
    set_qty: i64,
    wanted: bool,
    location_id: Option<i64>,
    purchase_id: Option<i64>,
) -> Result<(i64, i64, Vec<i64>), DbError> {
    let copies = set_qty.max(1);
    let note = format!("Z zestawu {set_sku}");
    let mut fig_rows = 0i64;
    let mut items_created = 0i64;
    let mut new_product_ids = Vec::new();

    for fig in figs {
        let sku = fig.sku.trim();
        if sku.is_empty() {
            continue;
        }
        let rb_sku = fig
            .rebrickable_sku
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty());
        let per_set = i64::from(fig.quantity.max(1));
        let existing = match get_product_by_sku(conn, sku)? {
            Some(product) => Some(product),
            None => match rb_sku {
                Some(rb) => get_product_by_sku(conn, rb)?,
                None => None,
            },
        };
        let product_id = if let Some(existing) = existing {
            if existing.product_type != "FIGURE" {
                continue;
            }
            existing.id
        } else {
            let validated = ValidatedProduct {
                sku: sku.to_string(),
                name: {
                    let name = fig.name.trim();
                    if name.is_empty() {
                        sku.to_string()
                    } else {
                        name.to_string()
                    }
                },
                product_type: "FIGURE".into(),
                series: None,
                release_year: None,
                piece_count: None,
                image_path: None,
                description: rb_sku.map(str::to_string),
                notes: Some(note.clone()),
                wanted,
                wanted_price_grosze: None,
                wanted_qty: 1,
            };
            let id = products::insert_product(conn, &validated)?;
            new_product_ids.push(id);
            id
        };
        fig_rows += 1;
        if wanted {
            products::mark_wanted(conn, product_id, true, None)?;
            continue;
        }
        let Some(location_id) = location_id else {
            return Err(DbError::Business(
                "Wybierz magazyn docelowy przed dodaniem minifigurek".into(),
            ));
        };
        for _ in 0..(per_set * copies) {
            let item_id = create_owned_item(
                conn,
                product_id,
                0,
                None,
                Some("BrickLink"),
                Some("Complete"),
                Some(&note),
                Some(location_id),
            )?;
            items_created += 1;
            conn.execute(
                "UPDATE inventory_items SET received_free = 1 WHERE id = ?1",
                [item_id],
            )?;
            if let Some(purchase_id) = purchase_id {
                conn.execute(
                    "INSERT INTO purchase_items (
                        purchase_id, product_id, inventory_item_id, unit_cost_grosze
                     ) VALUES (?1, ?2, ?3, 0)",
                    params![purchase_id, product_id, item_id],
                )?;
                conn.execute(
                    "INSERT INTO stock_movements (
                        inventory_item_id, movement_type, to_status,
                        reference_type, reference_id, note
                     ) VALUES (?1, 'PURCHASE', 'IN_STOCK', 'purchase', ?2, ?3)",
                    params![
                        item_id,
                        purchase_id,
                        format!("Minifigurka z zestawu {set_sku}")
                    ],
                )?;
            }
        }
    }
    Ok((fig_rows, items_created, new_product_ids))
}

pub fn list_import_figure_skus(
    conn: &Connection,
    purchase_id: Option<i64>,
) -> Result<Vec<String>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT p.sku
         FROM products p
         JOIN purchase_items pi ON pi.product_id = p.id
         JOIN purchases pu ON pu.id = pi.purchase_id
         WHERE p.product_type = 'FIGURE'
           AND (pu.order_number LIKE 'IMPORT-%' OR pu.order_number LIKE 'CSV %' OR pu.order_number LIKE 'XML %')
           AND (?1 IS NULL OR pu.id = ?1)
         ORDER BY p.sku COLLATE NOCASE",
    )?;
    let rows = stmt.query_map(params![purchase_id], |row| row.get(0))?;
    let mut out = Vec::new();
    for sku in rows {
        out.push(sku?);
    }
    Ok(out)
}

pub fn merge_import_product_ids(
    conn: &Connection,
    purchase_id: i64,
    extra_ids: &[i64],
) -> Result<(), DbError> {
    if extra_ids.is_empty() {
        return Ok(());
    }
    let notes: Option<String> = conn
        .query_row(
            "SELECT notes FROM purchases WHERE id = ?1",
            [purchase_id],
            |row| row.get(0),
        )
        .optional()?;
    let mut ids = parse_product_ids(notes.as_deref());
    for id in extra_ids {
        if !ids.contains(id) {
            ids.push(*id);
        }
    }
    let hash = parse_file_hash(notes.as_deref());
    conn.execute(
        "UPDATE purchases SET notes = ?1 WHERE id = ?2",
        params![format_import_notes(&ids, hash.as_deref()), purchase_id],
    )?;
    Ok(())
}

fn compose_notes(row: &KlockoRow) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(notes) = empty_opt(&row.notes) {
        parts.push(notes);
    }
    if let Some(labels) = empty_opt(&row.labels) {
        parts.push(format!("Etykiety: {labels}"));
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" | "))
    }
}

fn empty_opt(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn parse_qty(raw: &str) -> Result<i64, DbError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(0);
    }
    trimmed
        .parse::<i64>()
        .map_err(|_| DbError::Business(format!("Niepoprawna ilość: {raw}")))
        .and_then(|value| {
            if value < 0 {
                Err(DbError::Business(format!("Ujemna ilość: {raw}")))
            } else {
                Ok(value)
            }
        })
}

/// „45.98” / „45,98” → grosze. Puste = 0.
pub fn parse_price_grosze(raw: &str) -> Result<i64, DbError> {
    let cleaned = raw.trim().replace(' ', "").replace(',', ".");
    if cleaned.is_empty() {
        return Ok(0);
    }
    let negative = cleaned.starts_with('-');
    let cleaned = cleaned.trim_start_matches('-');
    let (whole, frac) = match cleaned.split_once('.') {
        Some((w, f)) => (w, f),
        None => (cleaned, ""),
    };
    if whole.is_empty() || !whole.chars().all(|c| c.is_ascii_digit()) {
        return Err(DbError::Business(format!("Niepoprawna cena: {raw}")));
    }
    if frac.chars().any(|c| !c.is_ascii_digit()) || frac.len() > 2 {
        return Err(DbError::Business(format!("Niepoprawna cena: {raw}")));
    }
    let zloty: i64 = whole
        .parse()
        .map_err(|_| DbError::Business(format!("Niepoprawna cena: {raw}")))?;
    let grosz: i64 = format!("{frac:0<2}")
        .parse()
        .map_err(|_| DbError::Business(format!("Niepoprawna cena: {raw}")))?;
    let value = zloty
        .checked_mul(100)
        .and_then(|v| v.checked_add(grosz))
        .ok_or_else(|| DbError::Business(format!("Przepełnienie ceny: {raw}")))?;
    Ok(if negative { -value } else { value })
}

pub fn split_grosze(total: i64, n: i64) -> Vec<i64> {
    if n <= 0 {
        return Vec::new();
    }
    let base = total / n;
    let rem = total % n;
    (0..n)
        .map(|i| if i < rem { base + 1 } else { base })
        .collect()
}

fn normalize_date(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.len() == 10 && trimmed.as_bytes()[4] == b'-' && trimmed.as_bytes()[7] == b'-' {
        Some(trimmed.to_string())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use std::path::PathBuf;

    #[test]
    fn parses_prices_and_splits() {
        assert_eq!(parse_price_grosze("45.98").unwrap(), 4598);
        assert_eq!(parse_price_grosze("").unwrap(), 0);
        assert_eq!(split_grosze(100, 3), vec![34, 33, 33]);
        assert_eq!(split_grosze(13332, 3), vec![4444, 4444, 4444]);
    }

    #[test]
    fn preview_then_import_then_undo_sample() {
        let db = Database::open_in_memory().unwrap();
        let fixture =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/klockoradar-sample.csv");

        let preview = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &fixture, ListMode::Stock))
            .unwrap();
        assert_eq!(preview.owned_rows, 3);
        assert_eq!(preview.wishlist_rows, 0);
        assert_eq!(preview.items_to_create, 5);

        let wanted_preview = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &fixture, ListMode::Wanted))
            .unwrap();
        assert_eq!(wanted_preview.wishlist_rows, 1);
        assert_eq!(wanted_preview.owned_rows, 0);

        let location_id = db
            .with_conn(|conn| {
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        let result = db
            .with_conn(|conn| import_klockoradar_csv(conn, &fixture, Some(location_id), ListMode::Stock))
            .unwrap();
        assert_eq!(result.items_created, 5);
        let again = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &fixture, ListMode::Stock))
            .unwrap();
        assert!(again.already_imported);
        let purchase_id = result.purchase_id.expect("purchase");
        let order_number: String = db
            .with_conn(|conn| {
                Ok(conn.query_row(
                    "SELECT order_number FROM purchases WHERE id = ?1",
                    [purchase_id],
                    |row| row.get(0),
                )?)
            })
            .unwrap();
        assert!(
            order_number.starts_with("CSV ") && order_number.contains("/"),
            "{order_number}"
        );

        let undo = db
            .with_conn(|conn| undo_csv_import(conn, purchase_id))
            .unwrap();
        assert_eq!(undo.items_removed, 5);
        assert_eq!(undo.products_removed, 3);

        let after_undo = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &fixture, ListMode::Stock))
            .unwrap();
        assert!(
            !after_undo.already_imported,
            "po cofnięciu importu nie powinno być ostrzeżenia „już importowane”"
        );

        db.with_conn(|conn| {
            let items: i64 =
                conn.query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))?;
            let products: i64 =
                conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
            let purchases: i64 =
                conn.query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))?;
            assert_eq!(items, 0);
            assert_eq!(products, 0);
            assert_eq!(purchases, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn undo_drops_legacy_hash_without_file_hash_note() {
        let db = Database::open_in_memory().unwrap();
        let fixture =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/klockoradar-sample.csv");
        let location_id = db
            .with_conn(|conn| {
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        let purchase_id = db
            .with_conn(|conn| {
                let result =
                    import_klockoradar_csv(conn, &fixture, Some(location_id), ListMode::Stock)?;
                let id = result.purchase_id.expect("purchase");
                conn.execute(
                    "UPDATE purchases SET notes = 'Import CSV KlockoRadar\nPRODUCT_IDS:1' WHERE id = ?1",
                    [id],
                )?;
                Ok(id)
            })
            .unwrap();
        let flagged = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &fixture, ListMode::Stock))
            .unwrap();
        assert!(flagged.already_imported);
        db.with_conn(|conn| undo_csv_import(conn, purchase_id))
            .unwrap();
        let after = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &fixture, ListMode::Stock))
            .unwrap();
        assert!(!after.already_imported);
    }

    #[test]
    fn export_roundtrip_sample() {
        let db = Database::open_in_memory().unwrap();
        let fixture =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/klockoradar-sample.csv");
        let location_id = db
            .with_conn(|conn| {
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        db.with_conn(|conn| import_klockoradar_csv(conn, &fixture, Some(location_id), ListMode::Stock))
            .unwrap();
        db.with_conn(|conn| import_klockoradar_csv(conn, &fixture, None, ListMode::Wanted))
            .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let out = dir.path().join("export.csv");
        let exported = db
            .with_conn(|conn| export_klockoradar_csv(conn, &out, ListMode::Stock))
            .unwrap();
        assert_eq!(exported.owned_rows, 3);
        assert_eq!(exported.wishlist_rows, 0);

        let wanted_out = dir.path().join("wanted.csv");
        let wanted_exported = db
            .with_conn(|conn| export_klockoradar_csv(conn, &wanted_out, ListMode::Wanted))
            .unwrap();
        assert_eq!(wanted_exported.wishlist_rows, 1);

        let preview = db
            .with_conn(|conn| preview_klockoradar_csv(conn, &out, ListMode::Stock))
            .unwrap();
        assert_eq!(preview.owned_rows, 3);
        assert_eq!(preview.items_to_create, 5);
    }

    #[test]
    fn imports_sample_fixture() {
        let db = Database::open_in_memory().unwrap();
        let fixture =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/klockoradar-sample.csv");
        let location_id = db
            .with_conn(|conn| {
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        let result = db
            .with_conn(|conn| import_klockoradar_csv(conn, &fixture, Some(location_id), ListMode::Stock))
            .unwrap();
        assert_eq!(result.rows_read, 4);
        assert_eq!(result.products_created, 3);
        assert_eq!(result.wishlist_rows, 0);
        assert_eq!(result.items_created, 5);
        assert!(result.purchase_id.is_some());

        let wanted = db
            .with_conn(|conn| import_klockoradar_csv(conn, &fixture, None, ListMode::Wanted))
            .unwrap();
        assert_eq!(wanted.wishlist_rows, 1);
        assert_eq!(wanted.items_created, 0);

        db.with_conn(|conn| {
            let pack_cost: i64 = conn.query_row(
                "SELECT purchase_price_grosze FROM inventory_items i
                 JOIN products p ON p.id = i.product_id
                 WHERE p.sku = '75431' LIMIT 1",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(pack_cost, 4444);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn imports_into_selected_location() {
        let db = Database::open_in_memory().unwrap();
        let fixture =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fixtures/klockoradar-sample.csv");
        let location_id = db
            .with_conn(|conn| {
                conn.execute(
                    "INSERT INTO locations (name) VALUES ('Magazyn Dom')",
                    [],
                )?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        db.with_conn(|conn| import_klockoradar_csv(conn, &fixture, Some(location_id), ListMode::Stock))
            .unwrap();
        db.with_conn(|conn| {
            let with_loc: i64 = conn.query_row(
                "SELECT COUNT(*) FROM inventory_items WHERE location_id = ?1",
                [location_id],
                |row| row.get(0),
            )?;
            assert_eq!(with_loc, 5);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn imports_full_klockoradar_export_when_present() {
        let path = PathBuf::from("/home/bachutm/Pulpit/klockoradar-kolekcja.csv");
        if !path.is_file() {
            return;
        }
        let db = Database::open_in_memory().unwrap();
        let location_id = db
            .with_conn(|conn| {
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        let result = db
            .with_conn(|conn| import_klockoradar_csv(conn, &path, Some(location_id), ListMode::Stock))
            .unwrap();
        assert_eq!(result.items_created, 78);
        let wanted = db
            .with_conn(|conn| import_klockoradar_csv(conn, &path, None, ListMode::Wanted))
            .unwrap();
        assert_eq!(wanted.wishlist_rows, 7);
    }

    #[test]
    fn insert_minifigs_creates_figure_stock() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            let (figs, items, ids) = insert_minifigs_for_set(
                conn,
                "75301",
                &[MinifigToInsert {
                    sku: "sw0001".into(),
                    name: "Trooper".into(),
                    quantity: 2,
                    rebrickable_sku: Some("fig-000001".into()),
                }],
                1,
                false,
                Some(location_id),
                None,
            )?;
            assert_eq!(figs, 1);
            assert_eq!(items, 2);
            assert_eq!(ids.len(), 1);
            let kind: String = conn.query_row(
                "SELECT product_type FROM products WHERE sku = 'sw0001'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(kind, "FIGURE");
            let desc: String = conn.query_row(
                "SELECT description FROM products WHERE sku = 'sw0001'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(desc, "fig-000001");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn import_figure_skus_are_only_import_minifigs() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO purchases (purchase_date, order_number) VALUES ('2024-01-01', 'IMPORT-CSV-1')",
                [],
            )?;
            let import_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO purchases (purchase_date, order_number) VALUES ('2024-01-02', 'PZ-9')",
                [],
            )?;
            let other_id = conn.last_insert_rowid();
            insert_minifigs_for_set(
                conn,
                "75301",
                &[MinifigToInsert {
                    sku: "sw0001".into(),
                    name: "sw0001".into(),
                    quantity: 1,
                    rebrickable_sku: None,
                }],
                1,
                false,
                Some(location_id),
                Some(import_id),
            )?;
            let set_id = products::insert_product(
                conn,
                &ValidatedProduct {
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
                    wanted_qty: 1,
                },
            )?;
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze, location_id)
                 VALUES (?1, 'SET-1', 0, ?2)",
                params![set_id, location_id],
            )?;
            let set_item = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO purchase_items (purchase_id, product_id, inventory_item_id, unit_cost_grosze)
                 VALUES (?1, ?2, ?3, 0)",
                params![import_id, set_id, set_item],
            )?;
            insert_minifigs_for_set(
                conn,
                "1",
                &[MinifigToInsert {
                    sku: "cas001".into(),
                    name: "Other".into(),
                    quantity: 1,
                    rebrickable_sku: None,
                }],
                1,
                false,
                Some(location_id),
                Some(other_id),
            )?;

            assert_eq!(
                list_import_figure_skus(conn, None)?,
                vec!["sw0001".to_string()]
            );
            assert_eq!(
                list_import_figure_skus(conn, Some(import_id))?,
                vec!["sw0001".to_string()]
            );
            assert!(list_import_figure_skus(conn, Some(other_id))?.is_empty());

            products::apply_figure_catalog(
                conn,
                "sw0001",
                "sw0001a",
                "Stormtrooper",
                Some("Star Wars"),
                Some(2014),
                None,
                None,
            )?;
            let sku: String = conn.query_row(
                "SELECT sku FROM products WHERE name = 'Stormtrooper'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(sku, "sw0001a");
            let series: String = conn.query_row(
                "SELECT series FROM products WHERE sku = 'sw0001a'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(series, "Star Wars");
            assert_eq!(
                list_import_figure_skus(conn, Some(import_id))?,
                vec!["sw0001a".to_string()]
            );
            products::apply_figure_catalog(
                conn,
                "sw0001a",
                "75301",
                "Taken",
                None,
                None,
                None,
                None,
            )?;
            let still: String = conn.query_row(
                "SELECT sku FROM products WHERE name = 'Taken'",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(still, "sw0001a");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn import_csv_accepts_sealed_built_columns() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("alt.csv");
        std::fs::write(
            &path,
            "set_number,name,theme,type,purchase_price,purchase_date,store,sealed,built\n75301,X-Wing,Star Wars,owned,10.00,2024-01-01,Shop,1,2\n",
        )
        .unwrap();
        let location_id = db
            .with_conn(|conn| {
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                Ok(conn.last_insert_rowid())
            })
            .unwrap();
        let result = db
            .with_conn(|conn| {
                import_klockoradar_csv(conn, &path, Some(location_id), ListMode::Stock)
            })
            .unwrap();
        assert_eq!(result.products_created, 1);
        assert_eq!(result.items_created, 3);
    }
}
