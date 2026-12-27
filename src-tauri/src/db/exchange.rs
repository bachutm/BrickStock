//! Import / eksport BrickLink (XML) i Rebrickable (CSV) — zestawy / minifigurki.
//! Tryb stock / wanted / both — jak Magazyn / lista życzeń / Both.

use super::import_csv::{ExportResult, ImportPreview, ImportPreviewRow, ImportResult};
use super::list_mode::ListMode;
use super::inventory::{allocate_instance_number, insert_item};
use super::products::{self, get_product_by_sku};
use super::DbError;
use crate::validation::{ValidatedInventoryCreate, ValidatedProduct};
use rusqlite::{params, Connection};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub fn export_rebrickable_csv(
    conn: &Connection,
    path: &Path,
    mode: ListMode,
) -> Result<ExportResult, DbError> {
    let mut writer = csv::WriterBuilder::new()
        .quote_style(csv::QuoteStyle::Necessary)
        .from_path(path)
        .map_err(|err| DbError::Business(format!("CSV zapis: {err}")))?;
    writer
        .write_record(["Set Number", "Quantity"])
        .map_err(|err| DbError::Business(format!("CSV: {err}")))?;

    let mut rows_written = 0i64;
    let mut owned_rows = 0i64;
    let mut wishlist_rows = 0i64;

    if mode.include_stock() {
        for (sku, qty) in owned_qty_by_sku(conn)? {
            let set_num = to_rebrickable_set_num(&sku);
            writer
                .write_record([set_num.as_str(), qty.to_string().as_str()])
                .map_err(|err| DbError::Business(format!("CSV: {err}")))?;
            rows_written += 1;
            owned_rows += 1;
        }
    }
    if mode.include_wanted() {
        for sku in wishlist_skus(conn)? {
            let set_num = to_rebrickable_set_num(&sku);
            writer
                .write_record([set_num.as_str(), "1"])
                .map_err(|err| DbError::Business(format!("CSV: {err}")))?;
            rows_written += 1;
            wishlist_rows += 1;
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

struct RbCsvRow {
    sku: String,
    qty: i64,
    skipped: bool,
    theme: Option<String>,
}

fn read_rebrickable_rows(path: &Path) -> Result<Vec<RbCsvRow>, DbError> {
    let bytes = strip_utf8_bom(fs::read(path).map_err(DbError::Io)?);
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_reader(bytes.as_slice());
    let headers = reader
        .headers()
        .map_err(|err| DbError::Business(format!("CSV nagłówki: {err}")))?
        .iter()
        .map(|h| h.trim().to_ascii_lowercase())
        .collect::<Vec<_>>();

    let set_idx = find_header(
        &headers,
        &["set number", "set_number", "set_num", "setnum", "set"],
    )
    .ok_or_else(|| DbError::Business("Brak kolumny Set Number / set_num".into()))?;
    let qty_idx = find_header(&headers, &["quantity", "qty", "count"]).unwrap_or(usize::MAX);
    let theme_idx = find_header(&headers, &["theme", "series", "thema", "seria"]).unwrap_or(usize::MAX);

    let mut out = Vec::new();
    for record in reader.records() {
        let record = record.map_err(|err| DbError::Business(format!("CSV wiersz: {err}")))?;
        let set_raw = record.get(set_idx).unwrap_or("").trim();
        if set_raw.is_empty() {
            out.push(RbCsvRow {
                sku: String::new(),
                qty: 0,
                skipped: true,
                theme: None,
            });
            continue;
        }
        let qty = if qty_idx == usize::MAX {
            1
        } else {
            parse_qty(record.get(qty_idx).unwrap_or("1")).max(1)
        };
        let theme = if theme_idx == usize::MAX {
            None
        } else {
            let raw = record.get(theme_idx).unwrap_or("").trim();
            if raw.is_empty() {
                None
            } else {
                Some(raw.to_string())
            }
        };
        out.push(RbCsvRow {
            sku: from_rebrickable_set_num(set_raw),
            qty,
            skipped: false,
            theme,
        });
    }
    Ok(out)
}

fn exchange_preview_row(
    sku: String,
    name: String,
    series: Option<String>,
    row_type: &str,
    qty: i64,
    product_exists: bool,
    store: Option<String>,
    action: &str,
) -> ImportPreviewRow {
    ImportPreviewRow {
        sku,
        name,
        series,
        row_type: row_type.into(),
        sealed_qty: if row_type == "owned" { qty } else { 0 },
        built_qty: 0,
        qty,
        total_price_grosze: 0,
        unit_price_grosze: 0,
        purchase_date: None,
        store,
        product_exists,
        action: action.into(),
    }
}

pub fn preview_rebrickable_csv(
    conn: &Connection,
    path: &Path,
    mode: ListMode,
) -> Result<ImportPreview, DbError> {
    let parsed = read_rebrickable_rows(path)?;
    let as_wanted = mode.wanted_only();
    let mut rows = Vec::with_capacity(parsed.len());
    let mut owned_rows = 0i64;
    let mut wishlist_rows = 0i64;
    let mut skipped_rows = 0i64;
    let mut items_to_create = 0i64;

    for row in parsed {
        if row.skipped {
            skipped_rows += 1;
            rows.push(exchange_preview_row(
                row.sku,
                String::new(),
                None,
                "skipped",
                0,
                false,
                Some("Rebrickable".into()),
                "pominięte",
            ));
            continue;
        }
        let product_exists = get_product_by_sku(conn, &row.sku)?.is_some();
        if as_wanted {
            wishlist_rows += 1;
            rows.push(exchange_preview_row(
                row.sku.clone(),
                row.sku,
                row.theme.clone(),
                "wishlist",
                row.qty.max(1),
                product_exists,
                Some("Rebrickable".into()),
                "wishlist",
            ));
            continue;
        }
        owned_rows += 1;
        items_to_create += row.qty;
        rows.push(exchange_preview_row(
            row.sku.clone(),
            row.sku,
            row.theme.clone(),
            "owned",
            row.qty,
            product_exists,
            Some("Rebrickable".into()),
            "magazyn",
        ));
    }

    Ok(super::import_csv::with_already_imported(
        conn,
        path,
        ImportPreview {
            path: path.display().to_string(),
            rows,
            owned_rows,
            wishlist_rows,
            skipped_rows,
            items_to_create,
            total_cost_grosze: 0,
            already_imported: false,
        },
    ))
}

pub fn import_rebrickable_csv(
    conn: &Connection,
    path: &Path,
    location_id: Option<i64>,
    mode: ListMode,
) -> Result<ImportResult, DbError> {
    let location_id = if mode.wanted_only() {
        None
    } else {
        let id = location_id.ok_or_else(|| {
            DbError::Business("Wybierz magazyn docelowy przed importem".into())
        })?;
        ensure_location(conn, id)?;
        Some(id)
    };

    let parsed = read_rebrickable_rows(path)?;
    let tx = conn.unchecked_transaction()?;
    let mut result = ImportResult::default();
    let mut created_item_ids: Vec<(i64, i64, i64)> = Vec::new();

    for row in parsed {
        result.rows_read += 1;
        if row.skipped {
            result.skipped_rows += 1;
            continue;
        }
        let sku = row.sku;
        let qty = row.qty;
        let as_wanted = mode.wanted_only();
        result.imported_sets.push(super::import_csv::ImportSetJob {
            sku: sku.clone(),
            quantity: qty,
            wanted: as_wanted,
        });
        let product_id = upsert_product(
            &tx,
            &sku,
            &sku,
            "SET",
            row.theme.as_deref(),
            Some(if as_wanted {
                "Wanted Rebrickable"
            } else {
                "Import Rebrickable"
            }),
            &mut result,
        )?;
        if as_wanted {
            products::mark_wanted(&tx, product_id, true, None)?;
            result.wishlist_rows += 1;
            continue;
        }
        for _ in 0..qty {
            let id = create_owned_item(
                &tx,
                product_id,
                0,
                None,
                Some("Rebrickable"),
                Some("New"),
                Some("Import Rebrickable"),
                location_id,
            )?;
            created_item_ids.push((product_id, id, 0));
            result.items_created += 1;
        }
    }

    let file_hash = super::import_csv::file_content_hash(path).ok();
    let kind = "CSV";
    finalize_import(
        &tx,
        &mut result,
        &created_item_ids,
        kind,
        if mode.wanted_only() {
            "Rebrickable Wanted"
        } else {
            "Rebrickable"
        },
        file_hash.as_deref(),
    )?;
    tx.commit()?;
    let _ = super::import_csv::remember_import_hash(conn, path);
    Ok(result)
}

pub fn export_bricklink_xml(
    conn: &Connection,
    path: &Path,
    mode: ListMode,
) -> Result<ExportResult, DbError> {
    let mut xml = String::from("<INVENTORY>\n");
    let mut rows_written = 0i64;
    let mut owned_rows = 0i64;
    let mut wishlist_rows = 0i64;

    if mode.include_stock() {
        let mut counts: BTreeMap<(String, String, String), i64> = BTreeMap::new();
        let mut stmt = conn.prepare(
            "SELECT p.sku, p.product_type, COALESCE(i.condition_label, ''), COUNT(*)
             FROM inventory_items i
             JOIN products p ON p.id = i.product_id
             WHERE i.status IN ('IN_STOCK', 'RESERVED')
             GROUP BY p.sku, p.product_type, COALESCE(i.condition_label, '')
             ORDER BY p.sku COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })?;
        for row in rows {
            let (sku, product_type, condition, qty) = row?;
            counts.insert((sku, product_type, condition), qty);
        }
        for ((sku, product_type, condition), qty) in counts {
            let cond = if condition.to_ascii_lowercase().contains("używ")
                || condition.to_ascii_lowercase().contains("uzyw")
                || condition.eq_ignore_ascii_case("U")
            {
                "U"
            } else {
                "N"
            };
            append_bricklink_item(&mut xml, &sku, &product_type, cond, qty, false);
            rows_written += 1;
            owned_rows += 1;
        }
    }
    if mode.include_wanted() {
        for (sku, product_type) in wishlist_products(conn)? {
            append_bricklink_item(&mut xml, &sku, &product_type, "N", 1, true);
            rows_written += 1;
            wishlist_rows += 1;
        }
    }

    xml.push_str("</INVENTORY>\n");
    fs::write(path, xml).map_err(DbError::Io)?;
    Ok(ExportResult {
        path: path.display().to_string(),
        rows_written,
        owned_rows,
        wishlist_rows,
    })
}

pub fn import_bricklink_xml(
    conn: &Connection,
    path: &Path,
    location_id: Option<i64>,
    mode: ListMode,
) -> Result<ImportResult, DbError> {
    let location_id = if mode.wanted_only() {
        None
    } else {
        let id = location_id.ok_or_else(|| {
            DbError::Business("Wybierz magazyn docelowy przed importem".into())
        })?;
        ensure_location(conn, id)?;
        Some(id)
    };

    let raw = fs::read_to_string(path).map_err(DbError::Io)?;
    let items = parse_bricklink_items(&raw)?;
    let tx = conn.unchecked_transaction()?;
    let mut result = ImportResult::default();
    let mut created_item_ids: Vec<(i64, i64, i64)> = Vec::new();
    let as_wanted = mode.wanted_only();

    for item in items {
        result.rows_read += 1;
        if item.item_type != "S" && item.item_type != "M" && item.item_type != "P" {
            result.skipped_rows += 1;
            continue;
        }
        if item.item_id.is_empty() || item.qty <= 0 {
            result.skipped_rows += 1;
            continue;
        }
        let product_type = match item.item_type.as_str() {
            "M" => "FIGURE",
            "P" => "PART",
            _ => "SET",
        };
        let condition = match item.condition.as_str() {
            "U" => "Used",
            _ => "New",
        };
        if product_type == "SET" {
            result.imported_sets.push(super::import_csv::ImportSetJob {
                sku: item.item_id.clone(),
                quantity: item.qty,
                wanted: as_wanted,
            });
        }
        let product_id = upsert_product(
            &tx,
            &item.item_id,
            &item.item_id,
            product_type,
            None,
            Some(if as_wanted {
                "Wanted BrickLink"
            } else {
                "Import BrickLink"
            }),
            &mut result,
        )?;
        if as_wanted {
            products::mark_wanted(&tx, product_id, true, None)?;
            result.wishlist_rows += 1;
            continue;
        }
        for _ in 0..item.qty {
            let id = create_owned_item(
                &tx,
                product_id,
                0,
                None,
                Some("BrickLink"),
                Some(condition),
                Some("Import BrickLink"),
                location_id,
            )?;
            created_item_ids.push((product_id, id, 0));
            result.items_created += 1;
        }
    }

    let file_hash = super::import_csv::file_content_hash(path).ok();
    let kind = "XML";
    finalize_import(
        &tx,
        &mut result,
        &created_item_ids,
        kind,
        if as_wanted {
            "BrickLink Wanted"
        } else {
            "BrickLink"
        },
        file_hash.as_deref(),
    )?;
    tx.commit()?;
    let _ = super::import_csv::remember_import_hash(conn, path);
    Ok(result)
}

pub fn preview_bricklink_xml(
    conn: &Connection,
    path: &Path,
    mode: ListMode,
) -> Result<ImportPreview, DbError> {
    let raw = fs::read_to_string(path).map_err(DbError::Io)?;
    let items = parse_bricklink_items(&raw)?;
    let as_wanted = mode.wanted_only();
    let mut rows = Vec::with_capacity(items.len());
    let mut owned_rows = 0i64;
    let mut wishlist_rows = 0i64;
    let mut skipped_rows = 0i64;
    let mut items_to_create = 0i64;

    for item in items {
        let skip = (item.item_type != "S" && item.item_type != "M" && item.item_type != "P")
            || item.item_id.is_empty()
            || item.qty <= 0;
        if skip {
            skipped_rows += 1;
            let reason = if item.item_id.is_empty() {
                "brak SKU"
            } else if item.qty <= 0 {
                "qty ≤ 0"
            } else {
                "ITEMTYPE"
            };
            rows.push(exchange_preview_row(
                item.item_id,
                reason.into(),
                Some(item.item_type),
                "skipped",
                0,
                false,
                Some("BrickLink".into()),
                "pominięte",
            ));
            continue;
        }
        let product_type = match item.item_type.as_str() {
            "M" => "FIGURE",
            "P" => "PART",
            _ => "SET",
        };
        let product_exists = get_product_by_sku(conn, &item.item_id)?.is_some();
        if as_wanted {
            wishlist_rows += 1;
            rows.push(exchange_preview_row(
                item.item_id.clone(),
                item.item_id,
                Some(product_type.into()),
                "wishlist",
                item.qty.max(1),
                product_exists,
                Some("BrickLink".into()),
                "wishlist",
            ));
            continue;
        }
        owned_rows += 1;
        items_to_create += item.qty;
        rows.push(exchange_preview_row(
            item.item_id.clone(),
            item.item_id,
            Some(product_type.into()),
            "owned",
            item.qty,
            product_exists,
            Some("BrickLink".into()),
            "magazyn",
        ));
    }

    Ok(super::import_csv::with_already_imported(
        conn,
        path,
        ImportPreview {
            path: path.display().to_string(),
            rows,
            owned_rows,
            wishlist_rows,
            skipped_rows,
            items_to_create,
            total_cost_grosze: 0,
            already_imported: false,
        },
    ))
}

#[derive(Debug, Clone)]
struct BrickLinkItem {
    item_type: String,
    item_id: String,
    qty: i64,
    condition: String,
}

fn append_bricklink_item(
    xml: &mut String,
    sku: &str,
    product_type: &str,
    condition: &str,
    qty: i64,
    wanted: bool,
) {
    let item_type = if product_type.eq_ignore_ascii_case("FIGURE") {
        "M"
    } else {
        "S"
    };
    let item_id = xml_escape(&bricklink_item_id(sku));
    let qty_tag = if wanted { "MINQTY" } else { "QTY" };
    xml.push_str("  <ITEM>\n");
    xml.push_str(&format!("    <ITEMTYPE>{item_type}</ITEMTYPE>\n"));
    xml.push_str(&format!("    <ITEMID>{item_id}</ITEMID>\n"));
    xml.push_str("    <COLOR>0</COLOR>\n");
    xml.push_str(&format!("    <{qty_tag}>{qty}</{qty_tag}>\n"));
    xml.push_str(&format!("    <CONDITION>{condition}</CONDITION>\n"));
    xml.push_str("  </ITEM>\n");
}

fn parse_bricklink_items(raw: &str) -> Result<Vec<BrickLinkItem>, DbError> {
    let upper = raw.to_ascii_uppercase();
    if !upper.contains("<INVENTORY>") {
        return Err(DbError::Business(
            "Plik BrickLink musi zawierać <INVENTORY>".into(),
        ));
    }
    let mut out = Vec::new();
    let mut rest = raw;
    while let Some(start) = find_tag_ci(rest, "<ITEM>") {
        let after = &rest[start + 6..];
        let Some(end) = find_tag_ci(after, "</ITEM>") else {
            break;
        };
        let block = &after[..end];
        let item_type = tag_value(block, "ITEMTYPE")
            .unwrap_or_default()
            .to_ascii_uppercase();
        let item_id = tag_value(block, "ITEMID").unwrap_or_default();
        let qty = tag_value(block, "MINQTY")
            .or_else(|| tag_value(block, "QTY"))
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(1);
        let condition = tag_value(block, "CONDITION")
            .unwrap_or("N")
            .to_ascii_uppercase();
        out.push(BrickLinkItem {
            item_type,
            item_id: item_id.trim().to_string(),
            qty,
            condition,
        });
        rest = &after[end + 7..];
    }
    if out.is_empty() {
        return Err(DbError::Business("Brak pozycji <ITEM> w pliku BrickLink".into()));
    }
    Ok(out)
}

fn find_tag_ci(hay: &str, tag: &str) -> Option<usize> {
    hay.to_ascii_uppercase().find(&tag.to_ascii_uppercase())
}

fn tag_value<'a>(block: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}>");
    let close = format!("</{name}>");
    let upper = block.to_ascii_uppercase();
    let open_u = open.to_ascii_uppercase();
    let close_u = close.to_ascii_uppercase();
    let start = upper.find(&open_u)? + open.len();
    let end_rel = upper[start..].find(&close_u)?;
    Some(block[start..start + end_rel].trim())
}

fn owned_qty_by_sku(conn: &Connection) -> Result<BTreeMap<String, i64>, DbError> {
    let mut out = BTreeMap::new();
    let mut stmt = conn.prepare(
        "SELECT p.sku, COUNT(*)
         FROM inventory_items i
         JOIN products p ON p.id = i.product_id
         WHERE i.status IN ('IN_STOCK', 'RESERVED')
         GROUP BY p.sku
         ORDER BY p.sku COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)))?;
    for row in rows {
        let (sku, qty) = row?;
        out.insert(sku, qty);
    }
    Ok(out)
}

/// Wanted = flaga alertu, niezależnie od stanu magazynowego.
fn wishlist_skus(conn: &Connection) -> Result<Vec<String>, DbError> {
    Ok(wishlist_products(conn)?
        .into_iter()
        .map(|(sku, _)| sku)
        .collect())
}

fn wishlist_products(conn: &Connection) -> Result<Vec<(String, String)>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT p.sku, p.product_type
         FROM products p
         WHERE p.wanted = 1
         ORDER BY p.sku COLLATE NOCASE ASC",
    )?;
    let rows = stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn to_rebrickable_set_num(sku: &str) -> String {
    let trimmed = sku.trim();
    if trimmed.contains('-') {
        trimmed.to_string()
    } else {
        format!("{trimmed}-1")
    }
}

fn from_rebrickable_set_num(raw: &str) -> String {
    raw.trim().to_string()
}

fn bricklink_item_id(sku: &str) -> String {
    let trimmed = sku.trim();
    trimmed
        .rsplit_once('-')
        .and_then(|(base, suffix)| {
            if suffix.chars().all(|c| c.is_ascii_digit()) {
                Some(base.to_string())
            } else {
                None
            }
        })
        .unwrap_or_else(|| trimmed.to_string())
}

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn find_header(headers: &[String], aliases: &[&str]) -> Option<usize> {
    headers.iter().position(|h| aliases.iter().any(|a| h == a))
}

fn parse_qty(raw: &str) -> i64 {
    raw.trim()
        .replace(',', ".")
        .parse::<f64>()
        .ok()
        .map(|v| v.floor() as i64)
        .unwrap_or(1)
}

fn ensure_location(conn: &Connection, location_id: i64) -> Result<(), DbError> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM locations WHERE id = ?1",
        [location_id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(DbError::Business(format!(
            "Nie znaleziono magazynu #{location_id}"
        )));
    }
    Ok(())
}

fn upsert_product(
    conn: &Connection,
    sku: &str,
    name: &str,
    product_type: &str,
    series: Option<&str>,
    notes: Option<&str>,
    result: &mut ImportResult,
) -> Result<i64, DbError> {
    if let Some(existing) = get_product_by_sku(conn, sku)? {
        if existing.series.as_deref().unwrap_or("").is_empty() {
            if let Some(series) = series {
                products::apply_catalog_meta(conn, sku, Some(series), None, None, None)?;
            }
        }
        result.products_updated += 1;
        Ok(existing.id)
    } else {
        let validated = ValidatedProduct {
            sku: sku.to_string(),
            name: name.to_string(),
            product_type: product_type.to_string(),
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

fn finalize_import(
    conn: &Connection,
    result: &mut ImportResult,
    created_item_ids: &[(i64, i64, i64)],
    doc_kind: &str,
    vendor: &str,
    file_hash: Option<&str>,
) -> Result<(), DbError> {
    if created_item_ids.is_empty() && result.created_product_ids.is_empty() {
        return Ok(());
    }
    let purchase_date = crate::db::today_iso();
    let location_id = created_item_ids.first().and_then(|(_, item_id, _)| {
        conn.query_row(
            "SELECT location_id FROM inventory_items WHERE id = ?1",
            [*item_id],
            |row| row.get::<_, Option<i64>>(0),
        )
        .ok()
        .flatten()
    });
    let order_number = crate::db::allocate_doc_number_at(conn, doc_kind, &purchase_date, location_id)?;
    let ids = result
        .created_product_ids
        .iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let mut notes = format!("Import {vendor}\nPRODUCT_IDS:{ids}");
    if let Some(hash) = file_hash.map(str::trim).filter(|h| !h.is_empty()) {
        notes.push_str("\nFILE_HASH:");
        notes.push_str(hash);
    }
    conn.execute(
        "INSERT INTO purchases (vendor, purchase_date, order_number, extra_costs_grosze, notes)
         VALUES (?1, ?2, ?3, 0, ?4)",
        params![vendor, purchase_date, order_number, notes],
    )?;
    let purchase_id = conn.last_insert_rowid();
    result.purchase_id = Some(purchase_id);
    for (product_id, inventory_item_id, unit_cost) in created_item_ids {
        conn.execute(
            "INSERT INTO purchase_items (
                purchase_id, product_id, inventory_item_id, unit_cost_grosze
             ) VALUES (?1, ?2, ?3, ?4)",
            params![purchase_id, product_id, inventory_item_id, unit_cost],
        )?;
        conn.execute(
            "INSERT INTO stock_movements (
                inventory_item_id, movement_type, to_status,
                reference_type, reference_id, note
             ) VALUES (?1, 'PURCHASE', 'IN_STOCK', 'purchase', ?2, ?3)",
            params![
                inventory_item_id,
                purchase_id,
                format!("Import {vendor} → zakup #{purchase_id}")
            ],
        )?;
    }
    Ok(())
}

fn strip_utf8_bom(mut bytes: Vec<u8>) -> Vec<u8> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(0..3);
    }
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::locations::create_location;
    use crate::db::Database;
    use crate::validation::{validate_location_input, LocationInput};
    use tempfile::tempdir;

    #[test]
    fn rebrickable_roundtrip_and_bricklink_xml() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempdir().unwrap();
        db.with_conn(|conn| {
            let location_id = create_location(
                conn,
                &validate_location_input(&LocationInput {
                    code: "1".into(),
                    name: "Dom".into(),
                    parent_id: None,
                    notes: None,
                    kind: None,
                })
                .unwrap(),
            )?;
            let csv_path = dir.path().join("rb.csv");
            fs::write(&csv_path, "Set Number,Quantity\n75301-1,2\n").unwrap();
            let imported =
                import_rebrickable_csv(conn, &csv_path, Some(location_id), ListMode::Stock)?;
            assert_eq!(imported.items_created, 2);

            let out_csv = dir.path().join("rb-out.csv");
            let exported = export_rebrickable_csv(conn, &out_csv, ListMode::Stock)?;
            assert_eq!(exported.owned_rows, 1);

            let out_xml = dir.path().join("bl.xml");
            let xml = export_bricklink_xml(conn, &out_xml, ListMode::Stock)?;
            assert_eq!(xml.owned_rows, 1);
            let content = fs::read_to_string(&out_xml).unwrap();
            assert!(content.contains("<QTY>2</QTY>"));

            let bl_path = dir.path().join("bl-in.xml");
            fs::write(
                &bl_path,
                r#"<INVENTORY>
  <ITEM>
    <ITEMTYPE>S</ITEMTYPE>
    <ITEMID>75192</ITEMID>
    <COLOR>0</COLOR>
    <QTY>1</QTY>
    <CONDITION>N</CONDITION>
  </ITEM>
</INVENTORY>"#,
            )
            .unwrap();
            let bl = import_bricklink_xml(conn, &bl_path, Some(location_id), ListMode::Stock)?;
            assert_eq!(bl.items_created, 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn import_rebrickable_rolls_back_all_rows_on_error() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempdir().unwrap();
        db.with_conn(|conn| {
            let location_id = create_location(
                conn,
                &validate_location_input(&LocationInput {
                    code: "1".into(),
                    name: "Dom".into(),
                    parent_id: None,
                    notes: None,
                    kind: None,
                })
                .unwrap(),
            )?;
            conn.execute_batch(
                "CREATE TRIGGER fail_second_product AFTER INSERT ON products
                 WHEN (SELECT COUNT(*) FROM products) >= 2
                 BEGIN
                   SELECT RAISE(ABORT, 'test-abort');
                 END;",
            )?;
            let csv_path = dir.path().join("rb-fail.csv");
            fs::write(&csv_path, "Set Number,Quantity\n75301-1,1\n75192-1,1\n").unwrap();
            let err = import_rebrickable_csv(conn, &csv_path, Some(location_id), ListMode::Stock)
                .unwrap_err();
            assert!(matches!(err, DbError::Sqlite(_) | DbError::Business(_)));
            let products: i64 =
                conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
            let items: i64 =
                conn.query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))?;
            assert_eq!(products, 0);
            assert_eq!(items, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn wanted_roundtrip_matches_wishlist_products() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempdir().unwrap();
        db.with_conn(|conn| {
            let wanted_csv = dir.path().join("wanted.csv");
            fs::write(&wanted_csv, "Set Number,Quantity\n10294-1,1\n").unwrap();
            let imported = import_rebrickable_csv(conn, &wanted_csv, None, ListMode::Wanted)?;
            assert_eq!(imported.wishlist_rows, 1);
            assert_eq!(imported.items_created, 0);
            assert_eq!(imported.products_created, 1);

            let out_csv = dir.path().join("wanted-out.csv");
            let exported = export_rebrickable_csv(conn, &out_csv, ListMode::Wanted)?;
            assert_eq!(exported.wishlist_rows, 1);
            assert_eq!(exported.owned_rows, 0);

            let out_xml = dir.path().join("wanted.xml");
            let xml = export_bricklink_xml(conn, &out_xml, ListMode::Wanted)?;
            assert_eq!(xml.wishlist_rows, 1);
            let content = fs::read_to_string(&out_xml).unwrap();
            assert!(content.contains("<MINQTY>1</MINQTY>"));
            assert!(content.contains("<ITEMID>10294</ITEMID>"));

            let bl_wanted = dir.path().join("bl-wanted.xml");
            fs::write(
                &bl_wanted,
                r#"<INVENTORY>
  <ITEM>
    <ITEMTYPE>S</ITEMTYPE>
    <ITEMID>21318</ITEMID>
    <COLOR>0</COLOR>
    <MINQTY>1</MINQTY>
    <CONDITION>N</CONDITION>
  </ITEM>
</INVENTORY>"#,
            )
            .unwrap();
            let bl = import_bricklink_xml(conn, &bl_wanted, None, ListMode::Wanted)?;
            assert_eq!(bl.wishlist_rows, 1);
            assert_eq!(bl.items_created, 0);

            let both = export_rebrickable_csv(conn, &dir.path().join("both.csv"), ListMode::Both)?;
            assert_eq!(both.wishlist_rows, 2); // 10294 + 21318
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn preview_rebrickable_shows_skipped_empty_set_number() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempdir().unwrap();
        db.with_conn(|conn| {
            let csv_path = dir.path().join("rb-preview.csv");
            fs::write(&csv_path, "Set Number,Quantity\n75301-1,2\n,1\n75192-1,1\n").unwrap();
            let preview = preview_rebrickable_csv(conn, &csv_path, ListMode::Stock)?;
            assert_eq!(preview.owned_rows, 2);
            assert_eq!(preview.items_to_create, 3);
            assert_eq!(preview.skipped_rows, 1);
            assert_eq!(preview.rows.len(), 3);
            assert_eq!(preview.rows[1].row_type, "skipped");
            assert_eq!(preview.rows[0].action, "magazyn");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn preview_bricklink_shows_skipped_unknown_itemtype() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempdir().unwrap();
        db.with_conn(|conn| {
            let bl_path = dir.path().join("bl-preview.xml");
            fs::write(
                &bl_path,
                r#"<INVENTORY>
  <ITEM>
    <ITEMTYPE>S</ITEMTYPE>
    <ITEMID>75192</ITEMID>
    <QTY>2</QTY>
    <CONDITION>N</CONDITION>
  </ITEM>
  <ITEM>
    <ITEMTYPE>I</ITEMTYPE>
    <ITEMID>123</ITEMID>
    <QTY>1</QTY>
    <CONDITION>N</CONDITION>
  </ITEM>
  <ITEM>
    <ITEMTYPE>S</ITEMTYPE>
    <ITEMID></ITEMID>
    <QTY>1</QTY>
    <CONDITION>N</CONDITION>
  </ITEM>
</INVENTORY>"#,
            )
            .unwrap();
            let preview = preview_bricklink_xml(conn, &bl_path, ListMode::Stock)?;
            assert_eq!(preview.owned_rows, 1);
            assert_eq!(preview.items_to_create, 2);
            assert_eq!(preview.skipped_rows, 2);
            assert_eq!(preview.rows[1].row_type, "skipped");
            assert_eq!(preview.rows[2].row_type, "skipped");
            Ok(())
        })
        .unwrap();
    }
}
