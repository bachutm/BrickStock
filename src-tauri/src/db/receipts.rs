use super::products::{self, get_product_by_sku};
use super::purchases::{self, PurchaseDetail};
use super::DbError;
use crate::validation::purchase::PurchaseLineInput;
use crate::validation::{
    validate_product_input, validate_purchase_input, ProductInput, PurchaseInput,
};
use rusqlite::Connection;
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptLine {
    pub product_id: Option<i64>,
    pub sku: Option<String>,
    pub name: Option<String>,
    pub product_type: Option<String>,
    pub series: Option<String>,
    pub release_year: Option<i32>,
    pub piece_count: Option<i32>,
    pub quantity: i32,
    pub unit_cost_grosze: i64,
    #[serde(default)]
    pub unit_costs_grosze: Vec<i64>,
    pub condition_label: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub image_path: Option<String>,
    /// Wycena bieżąca w groszach. Brak albo 0 = nie ustawiono.
    #[serde(default)]
    pub market_value_grosze: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptInput {
    /// Istniejący produkt — jeśli None, tworzymy z pól poniżej.
    pub product_id: Option<i64>,
    pub sku: Option<String>,
    pub name: Option<String>,
    pub product_type: Option<String>,
    pub series: Option<String>,
    pub release_year: Option<i32>,
    pub piece_count: Option<i32>,
    pub quantity: i32,
    pub unit_cost_grosze: i64,
    /// Jedna cena na wszystkie albo dokładnie `quantity` cen.
    #[serde(default)]
    pub unit_costs_grosze: Vec<i64>,
    pub location_id: i64,
    pub purchase_date: String,
    pub vendor: Option<String>,
    pub notes: Option<String>,
    /// New / Used / Sealed / Complete / Incomplete
    pub condition_label: Option<String>,
    /// Całkowity koszt dostawy przyjęcia, w groszach. Brak pola = 0.
    #[serde(default)]
    pub extra_costs_grosze: i64,
    /// SKU Rebrickable minifigurki (fig-…), gdy sku to BrickLink.
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub image_path: Option<String>,
    /// Więcej niż jeden SKU. Puste = pola SKU powyżej.
    #[serde(default)]
    pub lines: Vec<ReceiptLine>,
    #[serde(default)]
    pub received_free: bool,
    #[serde(default)]
    pub market_value_grosze: Option<i64>,
}

pub fn create_receipt(conn: &Connection, input: &ReceiptInput) -> Result<PurchaseDetail, DbError> {
    if input.location_id <= 0 {
        return Err(DbError::Business("Magazyn docelowy jest wymagany".into()));
    }
    if input.extra_costs_grosze < 0 {
        return Err(DbError::Business("Koszt dostawy nie może być ujemny".into()));
    }
    let lines = effective_lines(input)?;

    let tx = conn.unchecked_transaction()?;
    let mut purchase_lines = Vec::with_capacity(lines.len());
    for line in &lines {
        let product_id = resolve_receipt_product(&tx, line)?;
        purchase_lines.push(PurchaseLineInput {
            product_id,
            quantity: line.quantity,
            unit_costs_grosze: receipt_unit_costs(line)?,
        });
    }
    let purchase = validate_purchase_input(&PurchaseInput {
        vendor: input.vendor.clone(),
        purchase_date: input.purchase_date.clone(),
        order_number: None,
        extra_costs_grosze: input.extra_costs_grosze,
        notes: input.notes.clone(),
        location_id: Some(input.location_id),
        condition_label: lines
            .first()
            .and_then(|line| line.condition_label.clone())
            .or_else(|| input.condition_label.clone()),
        lines: purchase_lines,
    })
    .map_err(|err| DbError::Business(err.to_string()))?;

    let purchase_id = purchases::insert_purchase(&tx, &purchase)?;
    apply_receipt_market_values(&tx, purchase_id, &lines)?;
    if input.received_free {
        crate::db::inventory::mark_purchase_received_free(&tx, purchase_id)?;
    }
    if let Some(notes) = input
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|value| value.to_lowercase().starts_with("z zestawu "))
    {
        tx.execute(
            "UPDATE inventory_items SET notes = ?1
             WHERE id IN (SELECT inventory_item_id FROM purchase_items WHERE purchase_id = ?2)",
            rusqlite::params![notes, purchase_id],
        )?;
    }
    tx.commit()?;
    purchases::get_purchase(conn, purchase_id)?
        .ok_or_else(|| DbError::Business("Nie udało się odczytać przyjęcia".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn new_sku_rolls_back_when_warehouse_missing() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let err = create_receipt(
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
                    unit_cost_grosze: 10_000,
                    unit_costs_grosze: vec![],
                    location_id: 999,
                    purchase_date: "2024-07-10".into(),
                    vendor: None,
                    notes: None,
                    condition_label: None,
                    extra_costs_grosze: 0,
                    description: None,
                    image_path: None,
                    lines: vec![],
                    received_free: false,
                    market_value_grosze: None,
                },
            )
            .unwrap_err();
            assert!(matches!(err, DbError::Business(_)));
            let products: i64 =
                conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
            let purchases: i64 =
                conn.query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))?;
            assert_eq!(products, 0);
            assert_eq!(purchases, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn per_piece_costs_create_separate_prices() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id: i64 =
                conn.query_row("SELECT id FROM locations", [], |row| row.get(0))?;
            let detail = create_receipt(
                conn,
                &ReceiptInput {
                    product_id: None,
                    sku: Some("75301".into()),
                    name: Some("X-Wing".into()),
                    product_type: Some("SET".into()),
                    series: None,
                    release_year: None,
                    piece_count: None,
                    quantity: 2,
                    unit_cost_grosze: 10_000,
                    unit_costs_grosze: vec![10_000, 15_000],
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
                    market_value_grosze: None,
                },
            )?;
            let mut costs: Vec<i64> = detail.items.iter().map(|item| item.unit_cost_grosze).collect();
            costs.sort();
            assert_eq!(costs, vec![10_000, 15_000]);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn two_skus_land_on_one_receipt() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id: i64 =
                conn.query_row("SELECT id FROM locations", [], |row| row.get(0))?;
            let detail = create_receipt(
                conn,
                &ReceiptInput {
                    product_id: None,
                    sku: None,
                    name: None,
                    product_type: None,
                    series: None,
                    release_year: None,
                    piece_count: None,
                    quantity: 1,
                    unit_cost_grosze: 0,
                    unit_costs_grosze: vec![],
                    location_id,
                    purchase_date: "2024-07-10".into(),
                    vendor: None,
                    notes: None,
                    condition_label: None,
                    extra_costs_grosze: 0,
                    description: None,
                    image_path: None,
                    lines: vec![
                        ReceiptLine {
                            product_id: None,
                            sku: Some("75301".into()),
                            name: Some("X-Wing".into()),
                            product_type: Some("SET".into()),
                            series: None,
                            release_year: None,
                            piece_count: None,
                            quantity: 1,
                            unit_cost_grosze: 10_000,
                            unit_costs_grosze: vec![],
                            condition_label: None,
                            description: None,
                            image_path: None,
                            market_value_grosze: None,
                        },
                        ReceiptLine {
                            product_id: None,
                            sku: Some("sw0001".into()),
                            name: Some("Luke".into()),
                            product_type: Some("FIGURE".into()),
                            series: None,
                            release_year: None,
                            piece_count: None,
                            quantity: 2,
                            unit_cost_grosze: 500,
                            unit_costs_grosze: vec![],
                            condition_label: None,
                            description: None,
                            image_path: None,
                            market_value_grosze: None,
                        },
                    ],
                    received_free: false,
                    market_value_grosze: None,
                },
            )?;
            assert_eq!(detail.items.len(), 3);
            let skus: Vec<&str> = detail.items.iter().map(|item| item.product_sku.as_str()).collect();
            assert!(skus.contains(&"75301"));
            assert_eq!(skus.iter().filter(|sku| **sku == "sw0001").count(), 2);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn receipt_stores_market_value_from_line() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id: i64 =
                conn.query_row("SELECT id FROM locations", [], |row| row.get(0))?;
            let detail = create_receipt(
                conn,
                &ReceiptInput {
                    product_id: None,
                    sku: Some("75301".into()),
                    name: Some("X-Wing".into()),
                    product_type: Some("SET".into()),
                    series: None,
                    release_year: None,
                    piece_count: None,
                    quantity: 2,
                    unit_cost_grosze: 10_000,
                    unit_costs_grosze: vec![],
                    location_id,
                    purchase_date: "2024-07-10".into(),
                    vendor: None,
                    notes: None,
                    condition_label: Some("New".into()),
                    extra_costs_grosze: 0,
                    description: None,
                    image_path: None,
                    lines: vec![],
                    received_free: false,
                    market_value_grosze: Some(25_000),
                },
            )?;
            let values: Vec<i64> = detail
                .items
                .iter()
                .map(|item| {
                    conn.query_row(
                        "SELECT market_value_grosze FROM inventory_items WHERE id = ?1",
                        [item.inventory_item_id],
                        |row| row.get(0),
                    )
                    .unwrap()
                })
                .collect();
            assert_eq!(values, vec![25_000, 25_000]);
            Ok(())
        })
        .unwrap();
    }
}

fn effective_lines(input: &ReceiptInput) -> Result<Vec<ReceiptLine>, DbError> {
    if !input.lines.is_empty() {
        return Ok(input.lines.clone());
    }
    Ok(vec![ReceiptLine {
        product_id: input.product_id,
        sku: input.sku.clone(),
        name: input.name.clone(),
        product_type: input.product_type.clone(),
        series: input.series.clone(),
        release_year: input.release_year,
        piece_count: input.piece_count,
        quantity: input.quantity,
        unit_cost_grosze: input.unit_cost_grosze,
        unit_costs_grosze: input.unit_costs_grosze.clone(),
        condition_label: input.condition_label.clone(),
        description: input.description.clone(),
        image_path: input.image_path.clone(),
        market_value_grosze: input.market_value_grosze,
    }])
}

fn apply_receipt_market_values(
    conn: &Connection,
    purchase_id: i64,
    lines: &[ReceiptLine],
) -> Result<(), DbError> {
    let mut stmt = conn.prepare(
        "SELECT inventory_item_id FROM purchase_items WHERE purchase_id = ?1 ORDER BY id",
    )?;
    let item_ids = stmt
        .query_map([purchase_id], |row| row.get::<_, i64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut offset = 0usize;
    for line in lines {
        let qty = line.quantity.max(0) as usize;
        let value = line.market_value_grosze.unwrap_or(0);
        if value < 0 {
            return Err(DbError::Business("Wycena nie może być ujemna".into()));
        }
        if value > 0 {
            for item_id in item_ids.iter().skip(offset).take(qty) {
                conn.execute(
                    "UPDATE inventory_items SET market_value_grosze = ?1, updated_at = datetime('now') WHERE id = ?2",
                    rusqlite::params![value, item_id],
                )?;
                conn.execute(
                    "INSERT INTO price_history (inventory_item_id, market_value_grosze, note)
                     VALUES (?1, ?2, 'utworzenie egzemplarza')",
                    rusqlite::params![item_id, value],
                )?;
            }
        }
        offset += qty;
    }
    Ok(())
}

fn receipt_unit_costs(input: &ReceiptLine) -> Result<Vec<i64>, DbError> {
    let qty = input.quantity as usize;
    let costs = if input.unit_costs_grosze.is_empty() {
        vec![input.unit_cost_grosze]
    } else {
        input.unit_costs_grosze.clone()
    };
    if costs.iter().any(|cost| *cost < 0) {
        return Err(DbError::Business("Cena nie może być ujemna".into()));
    }
    if costs.len() == 1 {
        return Ok(vec![costs[0]; qty]);
    }
    if costs.len() == qty {
        return Ok(costs);
    }
    Err(DbError::Business(
        "Liczba cen musi być 1 albo równa ilości sztuk".into(),
    ))
}

fn resolve_receipt_product(conn: &Connection, input: &ReceiptLine) -> Result<i64, DbError> {
    if let Some(product_id) = input.product_id.filter(|id| *id > 0) {
        let Some(existing) = products::get_product(conn, product_id)? else {
            return Err(DbError::Business(format!(
                "Nie znaleziono produktu #{product_id}"
            )));
        };
        if input.release_year.is_some() || input.piece_count.is_some() {
            products::apply_catalog_meta(
                conn,
                &existing.sku,
                None,
                None,
                input.release_year,
                input.piece_count,
            )?;
        }
        return Ok(product_id);
    }

    let sku = input
        .sku
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| {
            DbError::Business(
                "Numer zestawu / figurki (SKU) jest wymagany dla nowego produktu".into(),
            )
        })?;
    let name = input
        .name
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .ok_or_else(|| DbError::Business("Nazwa produktu jest wymagana".into()))?;

    if let Some(existing) = get_product_by_sku(conn, sku)? {
        if input.release_year.is_some()
            || input.piece_count.is_some()
            || input.series.as_deref().is_some_and(|v| !v.trim().is_empty())
        {
            products::apply_catalog_meta(
                conn,
                &existing.sku,
                input.series.as_deref(),
                None,
                input.release_year,
                input.piece_count,
            )?;
        }
        return Ok(existing.id);
    }

    let mut validated = validate_product_input(&ProductInput {
        sku: sku.to_string(),
        name: name.to_string(),
        product_type: input
            .product_type
            .clone()
            .unwrap_or_else(|| "SET".into()),
        series: input.series.clone(),
        release_year: input.release_year,
        piece_count: input.piece_count,
        image_path: input.image_path.clone(),
        description: input.description.clone(),
        notes: None,
        wanted: false,
        wanted_price_grosze: None,
        wanted_qty: None,
    })
    .map_err(|err| DbError::Business(err.to_string()))?;
    validated.product_type =
        crate::db::product_types::normalize_product_type(conn, &validated.product_type)?;
    products::insert_product(conn, &validated)
}
