use super::inventory::{allocate_instance_number, insert_item};
use super::products;
use super::DbError;
use crate::validation::purchase::allocate_extra_grosze;
use crate::validation::{ValidatedInventoryCreate, ValidatedPurchase};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseSummary {
    pub id: i64,
    pub vendor: Option<String>,
    pub purchase_date: String,
    pub order_number: Option<String>,
    pub extra_costs_grosze: i64,
    pub notes: Option<String>,
    pub item_count: i64,
    pub items_total_grosze: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemRow {
    pub id: i64,
    pub purchase_id: i64,
    pub product_id: i64,
    pub product_sku: String,
    pub product_name: String,
    pub inventory_item_id: i64,
    pub instance_number: String,
    pub unit_cost_grosze: i64,
    pub allocated_extra_grosze: i64,
    pub condition_label: Option<String>,
    pub product_type: String,
    pub image_path: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemEdit {
    pub inventory_item_id: i64,
    pub unit_cost_grosze: i64,
    pub condition_label: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseDetail {
    pub purchase: PurchaseSummary,
    pub items: Vec<PurchaseItemRow>,
    pub location_name: Option<String>,
}

pub fn list_purchases(conn: &Connection, limit: i64) -> Result<Vec<PurchaseSummary>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.vendor, p.purchase_date, p.order_number, p.extra_costs_grosze,
                p.notes, p.created_at,
                COUNT(pi.id) AS item_count,
                COALESCE(SUM(pi.unit_cost_grosze), 0) AS items_total
         FROM purchases p
         LEFT JOIN purchase_items pi ON pi.purchase_id = p.id
         GROUP BY p.id
         ORDER BY p.purchase_date DESC, p.id DESC
         LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], map_summary)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn get_purchase(conn: &Connection, id: i64) -> Result<Option<PurchaseDetail>, DbError> {
    let Some(purchase) = conn
        .query_row(
            "SELECT p.id, p.vendor, p.purchase_date, p.order_number, p.extra_costs_grosze,
                    p.notes, p.created_at,
                    COUNT(pi.id) AS item_count,
                    COALESCE(SUM(pi.unit_cost_grosze), 0) AS items_total
             FROM purchases p
             LEFT JOIN purchase_items pi ON pi.purchase_id = p.id
             WHERE p.id = ?1
             GROUP BY p.id",
            [id],
            map_summary,
        )
        .optional()?
    else {
        return Ok(None);
    };

    let mut stmt = conn.prepare(
        "SELECT pi.id, pi.purchase_id, pi.product_id,
                COALESCE(NULLIF(pi.product_sku, ''), p.sku),
                COALESCE(NULLIF(pi.product_name, ''), p.name),
                pi.inventory_item_id, i.instance_number, pi.unit_cost_grosze,
                pi.allocated_extra_grosze, i.condition_label,
                p.product_type, p.image_path, i.status
         FROM purchase_items pi
         JOIN products p ON p.id = pi.product_id
         JOIN inventory_items i ON i.id = pi.inventory_item_id
         WHERE pi.purchase_id = ?1
         ORDER BY pi.id ASC",
    )?;
    let rows = stmt.query_map([id], |row| {
        Ok(PurchaseItemRow {
            id: row.get(0)?,
            purchase_id: row.get(1)?,
            product_id: row.get(2)?,
            product_sku: row.get(3)?,
            product_name: row.get(4)?,
            inventory_item_id: row.get(5)?,
            instance_number: row.get::<_, Option<String>>(6)?.unwrap_or_default(),
            unit_cost_grosze: row.get(7)?,
            allocated_extra_grosze: row.get(8)?,
            condition_label: row.get(9)?,
            product_type: row.get(10)?,
            image_path: row.get(11)?,
            status: row.get(12)?,
        })
    })?;
    let mut items = Vec::new();
    for row in rows {
        items.push(row?);
    }
    let location_name = if let Some(first) = items.first() {
        let label = crate::db::locations::location_label_expr("l");
        conn.query_row(
            &format!(
                "SELECT {label} FROM inventory_items i
                 LEFT JOIN locations l ON l.id = i.location_id
                 WHERE i.id = ?1"
            ),
            [first.inventory_item_id],
            |row| row.get(0),
        )
        .optional()?
    } else {
        None
    };

    Ok(Some(PurchaseDetail {
        purchase,
        items,
        location_name,
    }))
}

pub fn update_purchase_meta(
    conn: &Connection,
    id: i64,
    vendor: Option<&str>,
    purchase_date: &str,
    notes: Option<&str>,
) -> Result<(), DbError> {
    let date = purchase_date.trim();
    if !crate::validation::purchase::is_iso_date(date) {
        return Err(DbError::Business(
            "Data zakupu musi mieć format RRRR-MM-DD".into(),
        ));
    }
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM purchases WHERE id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(DbError::Business("Nie znaleziono przyjęcia".into()));
    }
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE purchases SET vendor = ?1, purchase_date = ?2, notes = ?3 WHERE id = ?4",
        params![vendor, date, notes, id],
    )?;
    tx.execute(
        "UPDATE inventory_items SET purchase_date = ?1, purchase_source = ?2
         WHERE id IN (SELECT inventory_item_id FROM purchase_items WHERE purchase_id = ?3)",
        params![date, vendor, id],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn update_purchase_items(
    conn: &Connection,
    purchase_id: i64,
    items: &[PurchaseItemEdit],
) -> Result<(), DbError> {
    if items.is_empty() {
        return Ok(());
    }
    let tx = conn.unchecked_transaction()?;
    let extra: i64 = tx
        .query_row(
            "SELECT extra_costs_grosze FROM purchases WHERE id = ?1",
            [purchase_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or_else(|| DbError::Business("Nie znaleziono przyjęcia".into()))?;

    for edit in items {
        if edit.unit_cost_grosze < 0 {
            return Err(DbError::Business(
                "Cena pozycji nie może być ujemna".into(),
            ));
        }
        let current: Option<(String, i64, Option<String>)> = tx
            .query_row(
                "SELECT i.status, pi.unit_cost_grosze, i.condition_label
                 FROM purchase_items pi
                 JOIN inventory_items i ON i.id = pi.inventory_item_id
                 WHERE pi.purchase_id = ?1 AND pi.inventory_item_id = ?2",
                params![purchase_id, edit.inventory_item_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        let Some((status, old_cost, old_condition)) = current else {
            return Err(DbError::Business(
                "Pozycja nie należy do tego przyjęcia".into(),
            ));
        };
        let next_condition = edit
            .condition_label
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        let changed = old_cost != edit.unit_cost_grosze || old_condition != next_condition;
        if changed && status != "IN_STOCK" && status != "RESERVED" {
            return Err(DbError::Business(
                "Sprzedanej albo brakującej pozycji nie można zmienić".into(),
            ));
        }
        tx.execute(
            "UPDATE purchase_items SET unit_cost_grosze = ?1
             WHERE purchase_id = ?2 AND inventory_item_id = ?3",
            params![edit.unit_cost_grosze, purchase_id, edit.inventory_item_id],
        )?;
        tx.execute(
            "UPDATE inventory_items SET condition_label = ?1, updated_at = datetime('now')
             WHERE id = ?2",
            params![next_condition, edit.inventory_item_id],
        )?;
    }

    let mut stmt = tx.prepare(
        "SELECT pi.inventory_item_id, pi.unit_cost_grosze, i.received_free
         FROM purchase_items pi
         JOIN inventory_items i ON i.id = pi.inventory_item_id
         WHERE pi.purchase_id = ?1
         ORDER BY pi.id ASC",
    )?;
    let rows = stmt.query_map([purchase_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
        ))
    })?;
    let mut current_items = Vec::new();
    for row in rows {
        current_items.push(row?);
    }
    drop(stmt);
    let bases: Vec<i64> = current_items.iter().map(|(_, cost, _)| *cost).collect();
    let shares = allocate_extra_grosze(&bases, extra);
    for ((inventory_item_id, unit_cost, received_free), share) in
        current_items.into_iter().zip(shares)
    {
        tx.execute(
            "UPDATE purchase_items SET allocated_extra_grosze = ?1
             WHERE purchase_id = ?2 AND inventory_item_id = ?3",
            params![share, purchase_id, inventory_item_id],
        )?;
        let purchase_price = if received_free == 1 {
            0
        } else {
            unit_cost + share
        };
        tx.execute(
            "UPDATE inventory_items SET
                allocated_extra_grosze = ?1,
                purchase_price_grosze = ?2,
                updated_at = datetime('now')
             WHERE id = ?3",
            params![share, purchase_price, inventory_item_id],
        )?;
    }

    crate::db::accounting::resync_purchase_snapshot(&tx, purchase_id)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_receipt(conn: &Connection, purchase_id: i64) -> Result<(), DbError> {
    let tx = conn.unchecked_transaction()?;
    let exists: i64 = tx.query_row(
        "SELECT COUNT(*) FROM purchases WHERE id = ?1",
        [purchase_id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(DbError::Business("Nie znaleziono przyjęcia".into()));
    }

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
    let mut product_ids = Vec::new();
    for row in rows {
        let (item_id, product_id, status) = row?;
        if status == "SOLD" {
            return Err(DbError::Business(
                "Nie można usunąć przyjęcia: część egzemplarzy już sprzedana".into(),
            ));
        }
        let sales: i64 = tx.query_row(
            "SELECT COUNT(*) FROM sale_items WHERE inventory_item_id = ?1",
            [item_id],
            |row| row.get(0),
        )?;
        if sales > 0 {
            return Err(DbError::Business(
                "Nie można usunąć przyjęcia: część egzemplarzy już sprzedana".into(),
            ));
        }
        let stocktake: i64 = tx.query_row(
            "SELECT COUNT(*) FROM stocktake_lines WHERE inventory_item_id = ?1",
            [item_id],
            |row| row.get(0),
        )?;
        if stocktake > 0 {
            return Err(DbError::Business(
                "Nie można usunąć przyjęcia: egzemplarz jest w inwentaryzacji".into(),
            ));
        }
        item_ids.push(item_id);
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
    }
    tx.execute(
        "DELETE FROM accounting_purchases WHERE purchase_id = ?1",
        [purchase_id],
    )?;
    tx.execute(
        "DELETE FROM accounting_purchase_dismissed WHERE purchase_id = ?1",
        [purchase_id],
    )?;
    tx.execute("DELETE FROM purchases WHERE id = ?1", [purchase_id])?;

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
        let _ = tx.execute("DELETE FROM products WHERE id = ?1", [product_id]);
    }

    tx.commit()?;
    Ok(())
}

/// Tworzy przyjęcie + egzemplarze + ruchy w jednej transakcji.
pub fn create_purchase(conn: &Connection, input: &ValidatedPurchase) -> Result<i64, DbError> {
    let tx = conn.unchecked_transaction()?;
    let purchase_id = insert_purchase(&tx, input)?;
    tx.commit()?;
    Ok(purchase_id)
}

pub(crate) fn insert_purchase(conn: &Connection, input: &ValidatedPurchase) -> Result<i64, DbError> {
    let location_id = input.location_id.ok_or_else(|| {
        DbError::Business("Magazyn docelowy jest wymagany".into())
    })?;
    let location_exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM locations WHERE id = ?1",
        [location_id],
        |row| row.get(0),
    )?;
    if location_exists == 0 {
        return Err(DbError::Business(format!(
            "Nie znaleziono magazynu #{location_id}"
        )));
    }

    for line in &input.lines {
        if products::get_product(conn, line.product_id)?.is_none() {
            return Err(DbError::Business(format!(
                "Nie znaleziono produktu id={}",
                line.product_id
            )));
        }
    }

    let order_number = match &input.order_number {
        Some(value) => value.clone(),
        None => next_receipt_number(conn, &input.purchase_date, Some(location_id))?,
    };

    conn.execute(
        "INSERT INTO purchases (vendor, purchase_date, order_number, extra_costs_grosze, notes)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            input.vendor,
            input.purchase_date,
            order_number,
            input.extra_costs_grosze,
            input.notes,
        ],
    )?;
    let purchase_id = conn.last_insert_rowid();

    let mut units: Vec<(i64, i64)> = Vec::new();
    for line in &input.lines {
        for unit_cost in &line.unit_costs_grosze {
            units.push((line.product_id, *unit_cost));
        }
    }
    let bases: Vec<i64> = units.iter().map(|(_, cost)| *cost).collect();
    let shares = allocate_extra_grosze(&bases, input.extra_costs_grosze);

    for ((product_id, unit_cost), share) in units.into_iter().zip(shares) {
            let instance_number = allocate_instance_number(conn, product_id)?;
            let inventory_input = ValidatedInventoryCreate {
                product_id,
                purchase_price_grosze: unit_cost + share,
                purchase_date: Some(input.purchase_date.clone()),
                purchase_source: input.vendor.clone(),
                condition_label: input.condition_label.clone(),
                market_value_grosze: 0,
                location_id: Some(location_id),
                status: "IN_STOCK".into(),
                notes: None,
                allocated_extra_grosze: share,
            };
            let inventory_item_id = insert_item(conn, &inventory_input, &instance_number)?;

            let (product_sku, product_name): (String, String) = conn.query_row(
                "SELECT sku, name FROM products WHERE id = ?1",
                [product_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            conn.execute(
                "INSERT INTO purchase_items (
                    purchase_id, product_id, inventory_item_id, unit_cost_grosze,
                    allocated_extra_grosze, product_sku, product_name
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    purchase_id,
                    product_id,
                    inventory_item_id,
                    unit_cost,
                    share,
                    product_sku,
                    product_name
                ],
            )?;

            conn.execute(
                "INSERT INTO stock_movements (
                    inventory_item_id, movement_type, to_status,
                    reference_type, reference_id, note
                 ) VALUES (?1, 'PURCHASE', 'IN_STOCK', 'purchase', ?2, ?3)",
                params![
                    inventory_item_id,
                    purchase_id,
                    format!("{order_number} → {instance_number}")
                ],
            )?;
    }

    crate::db::accounting::on_purchase_created(conn, purchase_id)?;

    Ok(purchase_id)
}

fn next_receipt_number(
    conn: &Connection,
    purchase_date: &str,
    location_id: Option<i64>,
) -> Result<String, DbError> {
    crate::db::allocate_doc_number_at(conn, "PZ", purchase_date, location_id)
}

fn map_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<PurchaseSummary> {
    Ok(PurchaseSummary {
        id: row.get(0)?,
        vendor: row.get(1)?,
        purchase_date: row.get(2)?,
        order_number: row.get(3)?,
        extra_costs_grosze: row.get(4)?,
        notes: row.get(5)?,
        created_at: row.get(6)?,
        item_count: row.get(7)?,
        items_total_grosze: row.get(8)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::products::insert_product;
    use crate::db::Database;
    use crate::validation::purchase::PurchaseLineInput;
    use crate::validation::{
        validate_product_input, validate_purchase_input, ProductInput, PurchaseInput,
    };

    fn seed(conn: &Connection, sku: &str) -> i64 {
        insert_product(
            conn,
            &validate_product_input(&ProductInput {
                sku: sku.into(),
                name: sku.into(),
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
        )
        .unwrap()
    }

    #[test]
    fn create_purchase_makes_items_and_movements() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_a = seed(conn, "75301");
            let product_b = seed(conn, "SW0001");
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            let input = validate_purchase_input(&PurchaseInput {
                vendor: Some("BrickLink".into()),
                purchase_date: "2024-07-10".into(),
                order_number: Some("ORD-1".into()),
                extra_costs_grosze: 1_500,
                notes: Some("test".into()),
                location_id: Some(location_id),
                condition_label: Some("Nowy".into()),
                lines: vec![
                    PurchaseLineInput {
                        product_id: product_a,
                        quantity: 2,
                        unit_costs_grosze: vec![20_000],
                    },
                    PurchaseLineInput {
                        product_id: product_b,
                        quantity: 1,
                        unit_costs_grosze: vec![5_000],
                    },
                ],
            })
            .unwrap();

            let purchase_id = create_purchase(conn, &input)?;
            let detail = get_purchase(conn, purchase_id)?.expect("detail");
            assert_eq!(detail.items.len(), 3);
            assert_eq!(detail.purchase.extra_costs_grosze, 1_500);
            assert_eq!(detail.purchase.items_total_grosze, 45_000);
            let share_sum: i64 = detail
                .items
                .iter()
                .map(|item| item.allocated_extra_grosze)
                .sum();
            assert_eq!(share_sum, 1_500);
            assert_eq!(
                detail
                    .items
                    .iter()
                    .map(|item| (item.unit_cost_grosze, item.allocated_extra_grosze))
                    .collect::<Vec<_>>(),
                vec![(20_000, 667), (20_000, 667), (5_000, 166)]
            );
            assert!(detail
                .items
                .iter()
                .any(|item| item.instance_number == "75301.1"));
            assert!(detail
                .items
                .iter()
                .any(|item| item.instance_number == "75301.2"));
            assert!(detail
                .items
                .iter()
                .any(|item| item.instance_number == "SW0001.1"));
            assert!(detail.items.iter().all(|item| !item.product_type.is_empty()));
            let unvalued: i64 = conn.query_row(
                "SELECT COUNT(*) FROM inventory_items WHERE market_value_grosze = 0",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(unvalued, 3);

            let movements: i64 = conn.query_row(
                "SELECT COUNT(*) FROM stock_movements WHERE reference_type = 'purchase' AND reference_id = ?1",
                [purchase_id],
                |row| row.get(0),
            )?;
            assert_eq!(movements, 3);

            let listed = list_purchases(conn, 5)?;
            assert_eq!(listed.len(), 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn create_purchase_rolls_back_on_missing_product() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            let input = validate_purchase_input(&PurchaseInput {
                vendor: None,
                purchase_date: "2024-07-10".into(),
                order_number: None,
                extra_costs_grosze: 0,
                notes: None,
                location_id: Some(location_id),
                condition_label: None,
                lines: vec![PurchaseLineInput {
                    product_id: 999,
                    quantity: 1,
                    unit_costs_grosze: vec![100],
                }],
            })
            .unwrap();
            let err = create_purchase(conn, &input).unwrap_err();
            assert!(matches!(err, DbError::Business(_)));
            let count: i64 = conn
                .query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))?;
            assert_eq!(count, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn shipping_split_survives_reopen_and_leaves_old_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("warehouse.sqlite");
        {
            let db = Database::open(&path).unwrap();
            db.with_conn(|conn| {
                let product_id = seed(conn, "75313");
                conn.execute(
                    "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                     VALUES (?1, '75313.OLD', 11111)",
                    [product_id],
                )?;
                conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
                let location_id = conn.last_insert_rowid();
                let input = validate_purchase_input(&PurchaseInput {
                    vendor: Some("OLX".into()),
                    purchase_date: "2024-08-01".into(),
                    order_number: None,
                    extra_costs_grosze: 100,
                    notes: None,
                    location_id: Some(location_id),
                    condition_label: Some("Używany".into()),
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 3,
                        unit_costs_grosze: vec![1_000, 2_000, 7_000],
                    }],
                })
                .unwrap();
                create_purchase(conn, &input)?;
                let number: String = conn.query_row(
                    "SELECT order_number FROM purchases ORDER BY id DESC LIMIT 1",
                    [],
                    |row| row.get(0),
                )?;
                assert_eq!(number, "PZ 1/Dom/2024");
                Ok(())
            })
            .unwrap();
        }

        let db = Database::open(&path).unwrap();
        db.with_conn(|conn| {
            let (old_price, old_extra): (i64, i64) = conn.query_row(
                "SELECT purchase_price_grosze, allocated_extra_grosze
                 FROM inventory_items WHERE instance_number = '75313.OLD'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )?;
            assert_eq!(old_price, 11_111);
            assert_eq!(old_extra, 0);

            let shares: Vec<i64> = {
                let mut stmt = conn.prepare(
                    "SELECT allocated_extra_grosze FROM purchase_items ORDER BY id",
                )?;
                let rows = stmt.query_map([], |row| row.get(0))?;
                rows.collect::<Result<Vec<i64>, _>>()?
            };
            assert_eq!(shares.iter().sum::<i64>(), 100);
            let prices: Vec<i64> = {
                let mut stmt = conn.prepare(
                    "SELECT purchase_price_grosze FROM inventory_items
                     WHERE instance_number != '75313.OLD' ORDER BY id",
                )?;
                let rows = stmt.query_map([], |row| row.get(0))?;
                rows.collect::<Result<Vec<i64>, _>>()?
            };
            let bases = [1_000i64, 2_000, 7_000];
            assert_eq!(prices.len(), 3);
            for (price, (base, share)) in prices.iter().zip(bases.iter().zip(shares.iter())) {
                assert_eq!(*price, base + share);
            }
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn update_purchase_meta_changes_header_and_item_source() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed(conn, "75301");
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            let input = validate_purchase_input(&PurchaseInput {
                vendor: Some("A".into()),
                purchase_date: "2024-01-01".into(),
                order_number: Some("ORD-E".into()),
                extra_costs_grosze: 0,
                notes: Some("stare".into()),
                location_id: Some(location_id),
                condition_label: None,
                lines: vec![PurchaseLineInput {
                    product_id,
                    quantity: 1,
                    unit_costs_grosze: vec![10_000],
                }],
            })
            .unwrap();
            let purchase_id = create_purchase(conn, &input)?;
            update_purchase_meta(conn, purchase_id, Some("B"), "2024-02-02", Some("nowe"))?;
            let detail = get_purchase(conn, purchase_id)?.expect("detail");
            assert_eq!(detail.purchase.vendor.as_deref(), Some("B"));
            assert_eq!(detail.purchase.purchase_date, "2024-02-02");
            assert_eq!(detail.purchase.notes.as_deref(), Some("nowe"));
            let source: String = conn.query_row(
                "SELECT purchase_source FROM inventory_items WHERE id = ?1",
                [detail.items[0].inventory_item_id],
                |row| row.get(0),
            )?;
            assert_eq!(source, "B");
            conn.execute("UPDATE products SET name = 'Nowa nazwa' WHERE id = ?1", [product_id])?;
            let frozen = get_purchase(conn, purchase_id)?.expect("detail");
            assert_eq!(frozen.items[0].product_name, detail.items[0].product_name);
            assert_ne!(frozen.items[0].product_name, "Nowa nazwa");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn update_purchase_items_changes_cost_and_condition() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed(conn, "75301");
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            let input = validate_purchase_input(&PurchaseInput {
                vendor: Some("A".into()),
                purchase_date: "2024-01-01".into(),
                order_number: Some("ORD-I".into()),
                extra_costs_grosze: 0,
                notes: None,
                location_id: Some(location_id),
                condition_label: Some("New".into()),
                lines: vec![PurchaseLineInput {
                    product_id,
                    quantity: 1,
                    unit_costs_grosze: vec![10_000],
                }],
            })
            .unwrap();
            let purchase_id = create_purchase(conn, &input)?;
            let detail = get_purchase(conn, purchase_id)?.expect("detail");
            update_purchase_items(
                conn,
                purchase_id,
                &[PurchaseItemEdit {
                    inventory_item_id: detail.items[0].inventory_item_id,
                    unit_cost_grosze: 12_500,
                    condition_label: Some("Used".into()),
                }],
            )?;
            let updated = get_purchase(conn, purchase_id)?.expect("detail");
            assert_eq!(updated.items[0].unit_cost_grosze, 12_500);
            assert_eq!(updated.items[0].condition_label.as_deref(), Some("Used"));
            assert_eq!(updated.purchase.items_total_grosze, 12_500);
            let price: i64 = conn.query_row(
                "SELECT purchase_price_grosze FROM inventory_items WHERE id = ?1",
                [updated.items[0].inventory_item_id],
                |row| row.get(0),
            )?;
            assert_eq!(price, 12_500);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn delete_receipt_removes_unsold_items() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = seed(conn, "75301");
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let location_id = conn.last_insert_rowid();
            let input = validate_purchase_input(&PurchaseInput {
                vendor: Some("A".into()),
                purchase_date: "2024-01-01".into(),
                order_number: Some("ORD-D".into()),
                extra_costs_grosze: 0,
                notes: None,
                location_id: Some(location_id),
                condition_label: Some("New".into()),
                lines: vec![PurchaseLineInput {
                    product_id,
                    quantity: 1,
                    unit_costs_grosze: vec![10_000],
                }],
            })
            .unwrap();
            let purchase_id = create_purchase(conn, &input)?;
            delete_receipt(conn, purchase_id)?;
            assert!(get_purchase(conn, purchase_id)?.is_none());
            let items: i64 = conn.query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))?;
            assert_eq!(items, 0);
            Ok(())
        })
        .unwrap();
    }
}
