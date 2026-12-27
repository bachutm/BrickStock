use super::customers;
use super::inventory;
use super::DbError;
use crate::validation::ValidatedSale;
use lego_domain::realized_result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleSummary {
    pub id: i64,
    pub sale_date: String,
    pub channel: Option<String>,
    pub notes: Option<String>,
    pub inventory_item_id: i64,
    pub instance_number: String,
    pub product_sku: String,
    pub product_name: String,
    pub sale_price_grosze: i64,
    pub commission_grosze: i64,
    pub shipping_cost_grosze: i64,
    pub packaging_cost_grosze: i64,
    pub other_costs_grosze: i64,
    pub purchase_price_grosze: i64,
    pub result_grosze: i64,
    pub created_at: String,
    pub customer_id: Option<i64>,
    pub issue_number: Option<String>,
    pub customer_name: Option<String>,
    pub payment_method: Option<String>,
    pub shipping_method: Option<String>,
    pub sale_kind: String,
    pub shipping_charged_grosze: i64,
    pub reversed_at: Option<String>,
    pub reverse_number: Option<String>,
    pub customer_rating: Option<i64>,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleGift {
    pub inventory_item_id: i64,
    pub instance_number: String,
    pub product_sku: String,
    pub product_name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleLine {
    pub inventory_item_id: i64,
    pub instance_number: String,
    pub product_sku: String,
    pub product_name: String,
    pub sale_price_grosze: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleDetail {
    pub sale: SaleSummary,
    pub customer: Option<customers::CustomerView>,
    #[serde(default)]
    pub gifts: Vec<SaleGift>,
    #[serde(default)]
    pub lines: Vec<SaleLine>,
}

pub fn list_sales(conn: &Connection, limit: i64) -> Result<Vec<SaleSummary>, DbError> {
    let mut stmt = conn.prepare(&format!("{} ORDER BY s.sale_date DESC, s.id DESC LIMIT ?1", select_sql()))?;
    let rows = stmt.query_map([limit], map_summary)?;
    let mut out = Vec::new();
    for row in rows {
        let mut sale = row?;
        hydrate_customer(conn, &mut sale)?;
        out.push(sale);
    }
    Ok(out)
}

pub fn get_sale(conn: &Connection, id: i64) -> Result<Option<SaleDetail>, DbError> {
    let sale = conn
        .query_row(
            &format!("{} WHERE s.id = ?1", select_sql()),
            [id],
            map_summary,
        )
        .optional()?;
    match sale {
        Some(mut sale) => {
            hydrate_customer(conn, &mut sale)?;
            let customer = match sale.customer_id {
                Some(id) => customers::get_customer(conn, id).ok().flatten(),
                None => None,
            };
            let gifts = list_gifts(conn, sale.id, sale.inventory_item_id)?;
            let lines = list_lines(conn, sale.id)?;
            Ok(Some(SaleDetail {
                sale,
                customer,
                gifts,
                lines,
            }))
        }
        None => Ok(None),
    }
}

pub fn create_sale(conn: &Connection, input: &ValidatedSale) -> Result<i64, DbError> {
    let tx = conn.unchecked_transaction()?;

    let item = inventory::get_item(&tx, input.inventory_item_id)?
        .ok_or_else(|| DbError::Business("Nie znaleziono egzemplarza".into()))?;

    if item.status == "SOLD" {
        return Err(DbError::Business(
            "Egzemplarz jest już sprzedany".into(),
        ));
    }
    if item.status != "IN_STOCK" && item.status != "RESERVED" {
        return Err(DbError::Business(format!(
            "Nieprawidłowy status egzemplarza: {}",
            item.status
        )));
    }

    let already_sold: i64 = tx.query_row(
        "SELECT COUNT(*) FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE si.inventory_item_id = ?1 AND s.reversed_at IS NULL",
        [input.inventory_item_id],
        |row| row.get(0),
    )?;
    if already_sold > 0 {
        return Err(DbError::Business(
            "Ten egzemplarz ma już zapis sprzedaży".into(),
        ));
    }

    let result = realized_result(
        input.sale_price_grosze,
        item.purchase_price_grosze,
        input.commission_grosze,
        input.shipping_cost_grosze,
        input.packaging_cost_grosze,
        input.other_costs_grosze,
    )
    .map_err(|_| DbError::Business("Przepełnienie obliczeń wyniku sprzedaży".into()))?;

    let customer_id = resolve_customer(&tx, input)?;
    let issue_number = allocate_issue_number(&tx, &input.sale_date, item.location_id)?;

    tx.execute(
        "INSERT INTO sales (sale_date, channel, notes, customer_id, issue_number, payment_method, shipping_method, sale_kind, shipping_charged_grosze)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            input.sale_date,
            input.channel,
            input.notes,
            customer_id,
            issue_number,
            input.payment_method,
            input.shipping_method,
            input.sale_kind,
            input.shipping_charged_grosze
        ],
    )?;
    let sale_id = tx.last_insert_rowid();

    tx.execute(
        "INSERT INTO sale_items (
            sale_id, inventory_item_id, sale_price_grosze, commission_grosze,
            shipping_cost_grosze, packaging_cost_grosze, other_costs_grosze, result_grosze
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            sale_id,
            input.inventory_item_id,
            input.sale_price_grosze,
            input.commission_grosze,
            input.shipping_cost_grosze,
            input.packaging_cost_grosze,
            input.other_costs_grosze,
            result,
        ],
    )?;

    let updated = tx.execute(
        "UPDATE inventory_items
         SET status = 'SOLD', updated_at = datetime('now')
         WHERE id = ?1 AND status IN ('IN_STOCK', 'RESERVED')",
        [input.inventory_item_id],
    )?;
    if updated != 1 {
        return Err(DbError::Business(
            "Nie udało się oznaczyć egzemplarza jako sprzedanego".into(),
        ));
    }

    tx.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type, from_status, to_status,
            from_location_id, reference_type, reference_id, note
         ) VALUES (?1, 'SALE', ?2, 'SOLD', ?3, 'sale', ?4, ?5)",
        params![
            input.inventory_item_id,
            item.status,
            item.location_id,
            sale_id,
            format!("{issue_number} → {}", item.instance_number)
        ],
    )?;

    for line in &input.extra_items {
        attach_priced_item(&tx, sale_id, line.inventory_item_id, line.sale_price_grosze, &issue_number)?;
    }

    for gift_id in &input.gift_inventory_item_ids {
        attach_gift_item(&tx, sale_id, *gift_id, &issue_number)?;
    }

    crate::db::accounting::on_sale_created(&tx, sale_id)?;

    tx.commit()?;
    Ok(sale_id)
}

fn list_lines(conn: &Connection, sale_id: i64) -> Result<Vec<SaleLine>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT si.inventory_item_id, i.instance_number, p.sku, p.name, si.sale_price_grosze
         FROM sale_items si
         JOIN inventory_items i ON i.id = si.inventory_item_id
         JOIN products p ON p.id = i.product_id
         WHERE si.sale_id = ?1
         ORDER BY si.id",
    )?;
    let rows = stmt.query_map([sale_id], |row| {
        Ok(SaleLine {
            inventory_item_id: row.get(0)?,
            instance_number: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            product_sku: row.get(2)?,
            product_name: row.get(3)?,
            sale_price_grosze: row.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn list_gifts(
    conn: &Connection,
    sale_id: i64,
    main_item_id: i64,
) -> Result<Vec<SaleGift>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT si.inventory_item_id, i.instance_number, p.sku, p.name
         FROM sale_items si
         JOIN inventory_items i ON i.id = si.inventory_item_id
         JOIN products p ON p.id = i.product_id
         WHERE si.sale_id = ?1 AND si.inventory_item_id != ?2 AND si.sale_price_grosze = 0
         ORDER BY i.instance_number",
    )?;
    let rows = stmt.query_map([sale_id, main_item_id], |row| {
        Ok(SaleGift {
            inventory_item_id: row.get(0)?,
            instance_number: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            product_sku: row.get(2)?,
            product_name: row.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn attach_gift_item(
    tx: &Connection,
    sale_id: i64,
    item_id: i64,
    issue_number: &str,
) -> Result<(), DbError> {
    let item = inventory::get_item(tx, item_id)?
        .ok_or_else(|| DbError::Business("Nie znaleziono gratisu".into()))?;
    if item.status != "IN_STOCK" && item.status != "RESERVED" {
        return Err(DbError::Business(format!(
            "Gratis {} nie jest w magazynie",
            item.instance_number
        )));
    }
    let kind: String = match item.location_id {
        Some(location_id) => tx
            .query_row(
                "SELECT COALESCE(kind, 'STOCK') FROM locations WHERE id = ?1",
                [location_id],
                |row| row.get(0),
            )
            .optional()?
            .unwrap_or_else(|| "STOCK".into()),
        None => "STOCK".into(),
    };
    if kind != "PROMO" {
        return Err(DbError::Business(
            "Gratis tylko z magazynu reklamowego".into(),
        ));
    }
    let already: i64 = tx.query_row(
        "SELECT COUNT(*) FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE si.inventory_item_id = ?1 AND s.reversed_at IS NULL",
        [item_id],
        |row| row.get(0),
    )?;
    if already > 0 {
        return Err(DbError::Business(format!(
            "Gratis {} jest już na sprzedaży",
            item.instance_number
        )));
    }
    tx.execute(
        "INSERT INTO sale_items (
            sale_id, inventory_item_id, sale_price_grosze, commission_grosze,
            shipping_cost_grosze, packaging_cost_grosze, other_costs_grosze, result_grosze
         ) VALUES (?1, ?2, 0, 0, 0, 0, 0, 0)",
        params![sale_id, item_id],
    )?;
    let updated = tx.execute(
        "UPDATE inventory_items
         SET status = 'SOLD', updated_at = datetime('now')
         WHERE id = ?1 AND status IN ('IN_STOCK', 'RESERVED')",
        [item_id],
    )?;
    if updated != 1 {
        return Err(DbError::Business("Nie udało się oznaczyć gratisu".into()));
    }
    tx.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type, from_status, to_status,
            from_location_id, reference_type, reference_id, note
         ) VALUES (?1, 'SALE', ?2, 'SOLD', ?3, 'sale', ?4, ?5)",
        params![
            item_id,
            item.status,
            item.location_id,
            sale_id,
            format!("{issue_number} · Gratis → {}", item.instance_number)
        ],
    )?;
    Ok(())
}

fn attach_priced_item(
    tx: &Connection,
    sale_id: i64,
    item_id: i64,
    price: i64,
    issue_number: &str,
) -> Result<(), DbError> {
    let item = inventory::get_item(tx, item_id)?
        .ok_or_else(|| DbError::Business("Nie znaleziono egzemplarza".into()))?;
    if item.status != "IN_STOCK" && item.status != "RESERVED" {
        return Err(DbError::Business(format!(
            "Nieprawidłowy status egzemplarza: {}",
            item.status
        )));
    }
    let already: i64 = tx.query_row(
        "SELECT COUNT(*) FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE si.inventory_item_id = ?1 AND s.reversed_at IS NULL",
        [item_id],
        |row| row.get(0),
    )?;
    if already > 0 {
        return Err(DbError::Business(
            "Ten egzemplarz ma już zapis sprzedaży".into(),
        ));
    }
    let result = realized_result(price, item.purchase_price_grosze, 0, 0, 0, 0)
        .map_err(|_| DbError::Business("Przepełnienie obliczeń wyniku sprzedaży".into()))?;
    tx.execute(
        "INSERT INTO sale_items (
            sale_id, inventory_item_id, sale_price_grosze, commission_grosze,
            shipping_cost_grosze, packaging_cost_grosze, other_costs_grosze, result_grosze
         ) VALUES (?1, ?2, ?3, 0, 0, 0, 0, ?4)",
        params![sale_id, item_id, price, result],
    )?;
    let updated = tx.execute(
        "UPDATE inventory_items
         SET status = 'SOLD', updated_at = datetime('now')
         WHERE id = ?1 AND status IN ('IN_STOCK', 'RESERVED')",
        [item_id],
    )?;
    if updated != 1 {
        return Err(DbError::Business(
            "Nie udało się oznaczyć egzemplarza jako sprzedanego".into(),
        ));
    }
    tx.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type, from_status, to_status,
            from_location_id, reference_type, reference_id, note
         ) VALUES (?1, 'SALE', ?2, 'SOLD', ?3, 'sale', ?4, ?5)",
        params![
            item_id,
            item.status,
            item.location_id,
            sale_id,
            format!("{issue_number} → {}", item.instance_number)
        ],
    )?;
    Ok(())
}

pub fn undo_sale(conn: &Connection, sale_id: i64) -> Result<(), DbError> {
    let tx = conn.unchecked_transaction()?;
    let detail = get_sale(&tx, sale_id)?
        .ok_or_else(|| DbError::Business("Nie znaleziono sprzedaży".into()))?;
    if detail.sale.reversed_at.is_some() {
        return Err(DbError::Business("Sprzedaż już cofnięta".into()));
    }
    let mut item_ids = Vec::new();
    let mut stmt = tx.prepare("SELECT inventory_item_id FROM sale_items WHERE sale_id = ?1")?;
    let rows = stmt.query_map([sale_id], |row| row.get::<_, i64>(0))?;
    for row in rows {
        item_ids.push(row?);
    }
    drop(stmt);

    crate::db::accounting::on_sale_undone(&tx, sale_id)?;
    let reverse_location: Option<i64> = tx
        .query_row(
            "SELECT i.location_id FROM sale_items si
             JOIN inventory_items i ON i.id = si.inventory_item_id
             WHERE si.sale_id = ?1 LIMIT 1",
            [sale_id],
            |row| row.get(0),
        )
        .optional()?
        .flatten();
    let reverse_number =
        allocate_reverse_number(&tx, &detail.sale.sale_date, reverse_location)?;
    tx.execute(
        "UPDATE sales SET reversed_at = datetime('now'), reverse_number = ?1 WHERE id = ?2",
        params![reverse_number, sale_id],
    )?;

    for item_id in item_ids {
        let previous_status: String = tx
            .query_row(
                "SELECT from_status FROM stock_movements
                 WHERE reference_type = 'sale' AND reference_id = ?1
                   AND inventory_item_id = ?2 AND movement_type = 'SALE'
                 ORDER BY id DESC LIMIT 1",
                params![sale_id, item_id],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()?
            .flatten()
            .filter(|status| !status.is_empty())
            .unwrap_or_else(|| "IN_STOCK".into());
        let restore_status = if previous_status == "RESERVED" || previous_status == "IN_STOCK" {
            previous_status
        } else {
            "IN_STOCK".into()
        };
        let updated = tx.execute(
            "UPDATE inventory_items
             SET status = ?1, updated_at = datetime('now')
             WHERE id = ?2 AND status = 'SOLD'",
            params![restore_status, item_id],
        )?;
        if updated != 1 {
            return Err(DbError::Business(
                "Nie udało się przywrócić egzemplarza do magazynu".into(),
            ));
        }
        tx.execute(
            "INSERT INTO stock_movements (
                inventory_item_id, movement_type, from_status, to_status,
                reference_type, reference_id, note
             ) VALUES (?1, 'ADJUSTMENT', 'SOLD', ?2, 'sale_undo', ?3, ?4)",
            params![
                item_id,
                restore_status,
                sale_id,
                format!("{reverse_number} · Cofnięcie sprzedaży #{sale_id}")
            ],
        )?;
    }

    tx.commit()?;
    Ok(())
}

pub fn update_sale(
    conn: &Connection,
    sale_id: i64,
    input: &ValidatedSale,
) -> Result<(), DbError> {
    let tx = conn.unchecked_transaction()?;
    let detail = get_sale(&tx, sale_id)?
        .ok_or_else(|| DbError::Business("Nie znaleziono sprzedaży".into()))?;
    if detail.sale.reversed_at.is_some() {
        return Err(DbError::Business("Nie można edytować cofniętej sprzedaży".into()));
    }
    let sale = detail.sale;

    if sale.inventory_item_id != input.inventory_item_id {
        return Err(DbError::Business(
            "Korekta nie może zmienić egzemplarza — cofnij sprzedaż".into(),
        ));
    }

    let result = realized_result(
        input.sale_price_grosze,
        sale.purchase_price_grosze,
        input.commission_grosze,
        input.shipping_cost_grosze,
        input.packaging_cost_grosze,
        input.other_costs_grosze,
    )
    .map_err(|_| DbError::Business("Przepełnienie obliczeń wyniku sprzedaży".into()))?;

    let customer_id = if input.customer_id.is_some() || input.customer.is_some() {
        Some(resolve_customer(&tx, input)?)
    } else {
        sale.customer_id
    };

    tx.execute(
        "UPDATE sales
         SET sale_date = ?1, channel = ?2, notes = ?3, customer_id = ?4,
             payment_method = ?5, shipping_method = ?6,
             sale_kind = ?7, shipping_charged_grosze = ?8
         WHERE id = ?9",
        params![
            input.sale_date,
            input.channel,
            input.notes,
            customer_id,
            input.payment_method,
            input.shipping_method,
            input.sale_kind,
            input.shipping_charged_grosze,
            sale_id
        ],
    )?;
    tx.execute(
        "UPDATE sale_items
         SET sale_price_grosze = ?1,
             commission_grosze = ?2,
             shipping_cost_grosze = ?3,
             packaging_cost_grosze = ?4,
             other_costs_grosze = ?5,
             result_grosze = ?6
         WHERE id = (SELECT MIN(id) FROM sale_items WHERE sale_id = ?7)",
        params![
            input.sale_price_grosze,
            input.commission_grosze,
            input.shipping_cost_grosze,
            input.packaging_cost_grosze,
            input.other_costs_grosze,
            result,
            sale_id,
        ],
    )?;
    for line in &input.extra_items {
        let belongs: i64 = tx.query_row(
            "SELECT COUNT(*) FROM sale_items WHERE sale_id = ?1 AND inventory_item_id = ?2",
            params![sale_id, line.inventory_item_id],
            |row| row.get(0),
        )?;
        if belongs == 0 {
            return Err(DbError::Business(
                "Korekta nie może dodać egzemplarza — cofnij sprzedaż".into(),
            ));
        }
        let purchase: i64 = tx.query_row(
            "SELECT purchase_price_grosze FROM inventory_items WHERE id = ?1",
            [line.inventory_item_id],
            |row| row.get(0),
        )?;
        let line_result = realized_result(line.sale_price_grosze, purchase, 0, 0, 0, 0)
            .map_err(|_| DbError::Business("Przepełnienie obliczeń wyniku sprzedaży".into()))?;
        tx.execute(
            "UPDATE sale_items
             SET sale_price_grosze = ?1, result_grosze = ?2
             WHERE sale_id = ?3 AND inventory_item_id = ?4",
            params![
                line.sale_price_grosze,
                line_result,
                sale_id,
                line.inventory_item_id
            ],
        )?;
    }
    let kr_location: Option<i64> = tx.query_row(
        "SELECT location_id FROM inventory_items WHERE id = ?1",
        [sale.inventory_item_id],
        |row| row.get(0),
    )?;
    let kr = crate::db::allocate_doc_number_at(&tx, "KR", &input.sale_date, kr_location)?;
    tx.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type, from_status, to_status,
            reference_type, reference_id, note
         ) VALUES (?1, 'ADJUSTMENT', 'SOLD', 'SOLD', 'sale_edit', ?2, ?3)",
        params![
            sale.inventory_item_id,
            sale_id,
            format!("{kr} · Korekta sprzedaży #{sale_id}")
        ],
    )?;

    crate::db::accounting::on_sale_updated(&tx, sale_id)?;

    tx.commit()?;
    Ok(())
}

fn select_sql() -> &'static str {
    "SELECT s.id, s.sale_date, s.channel, s.notes,
            i.id, i.instance_number, p.sku, p.name,
            (SELECT COALESCE(SUM(sale_price_grosze), 0) FROM sale_items WHERE sale_id = s.id),
            si.commission_grosze, si.shipping_cost_grosze,
            si.packaging_cost_grosze, si.other_costs_grosze, i.purchase_price_grosze,
            (SELECT COALESCE(SUM(result_grosze), 0) FROM sale_items
              WHERE sale_id = s.id AND sale_price_grosze > 0),
            s.created_at, s.customer_id, s.issue_number,
            s.payment_method, s.shipping_method, s.reversed_at, s.reverse_number,
            s.customer_rating,
            (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id),
            s.sale_kind, s.shipping_charged_grosze
     FROM sales s
     JOIN sale_items si ON si.sale_id = s.id
       AND si.id = (SELECT MIN(id) FROM sale_items WHERE sale_id = s.id)
     JOIN inventory_items i ON i.id = si.inventory_item_id
     JOIN products p ON p.id = i.product_id"
}

fn map_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<SaleSummary> {
    Ok(SaleSummary {
        id: row.get(0)?,
        sale_date: row.get(1)?,
        channel: row.get(2)?,
        notes: row.get(3)?,
        inventory_item_id: row.get(4)?,
        instance_number: row.get::<_, Option<String>>(5)?.unwrap_or_default(),
        product_sku: row.get(6)?,
        product_name: row.get(7)?,
        sale_price_grosze: row.get(8)?,
        commission_grosze: row.get(9)?,
        shipping_cost_grosze: row.get(10)?,
        packaging_cost_grosze: row.get(11)?,
        other_costs_grosze: row.get(12)?,
        purchase_price_grosze: row.get(13)?,
        result_grosze: row.get(14)?,
        created_at: row.get(15)?,
        customer_id: row.get(16)?,
        issue_number: row.get(17)?,
        customer_name: None,
        payment_method: row.get(18)?,
        shipping_method: row.get(19)?,
        reversed_at: row.get(20)?,
        reverse_number: row.get(21)?,
        customer_rating: row.get(22)?,
        item_count: row.get(23)?,
        sale_kind: row.get::<_, Option<String>>(24)?.unwrap_or_else(|| "UNREGISTERED_ACTIVITY".into()),
        shipping_charged_grosze: row.get::<_, Option<i64>>(25)?.unwrap_or(0),
    })
}

pub fn list_sales_for_customer(
    conn: &Connection,
    customer_id: i64,
) -> Result<Vec<SaleSummary>, DbError> {
    let mut stmt = conn.prepare(&format!(
        "{} WHERE s.customer_id = ?1 ORDER BY s.sale_date DESC, s.id DESC",
        select_sql()
    ))?;
    let rows = stmt.query_map([customer_id], map_summary)?;
    let mut out = Vec::new();
    for row in rows {
        let mut sale = row?;
        hydrate_customer(conn, &mut sale)?;
        out.push(sale);
    }
    Ok(out)
}

pub fn set_customer_rating(conn: &Connection, sale_id: i64, rating: Option<i64>) -> Result<(), DbError> {
    if let Some(value) = rating {
        if !(1..=5).contains(&value) {
            return Err(DbError::Business("Ocena musi być od 1 do 5".into()));
        }
    }
    let n = conn.execute(
        "UPDATE sales SET customer_rating = ?1 WHERE id = ?2",
        params![rating, sale_id],
    )?;
    if n != 1 {
        return Err(DbError::Business("Nie znaleziono sprzedaży".into()));
    }
    Ok(())
}

fn hydrate_customer(conn: &Connection, sale: &mut SaleSummary) -> Result<(), DbError> {
    if let Some(id) = sale.customer_id {
        sale.customer_name = customers::display_name(conn, id).ok().flatten();
    }
    Ok(())
}

fn resolve_customer(conn: &Connection, input: &ValidatedSale) -> Result<i64, DbError> {
    if let Some(id) = input.customer_id {
        if customers::get_customer(conn, id)?.is_none() {
            return Err(DbError::Business("Nie znaleziono klienta".into()));
        }
        if let Some(draft) = &input.customer {
            customers::update_customer(conn, id, draft)?;
        }
        return Ok(id);
    }
    let draft = input
        .customer
        .as_ref()
        .ok_or_else(|| DbError::Business("Klient jest wymagany".into()))?;
    customers::insert_customer(conn, draft)
}

fn allocate_issue_number(
    conn: &Connection,
    sale_date: &str,
    location_id: Option<i64>,
) -> Result<String, DbError> {
    let year: i64 = sale_date
        .get(..4)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| DbError::Business("Data sprzedaży".into()))?;
    let n: i64 = conn.query_row(
        "INSERT INTO issue_counters (year, last_n) VALUES (?1, 1)
         ON CONFLICT(year) DO UPDATE SET last_n = last_n + 1
         RETURNING last_n",
        [year],
        |row| row.get(0),
    )?;
    let warehouse = crate::db::warehouse_doc_token(conn, location_id)?;
    Ok(format!("WZ {n}/{warehouse}/{year}"))
}

fn allocate_reverse_number(
    conn: &Connection,
    sale_date: &str,
    location_id: Option<i64>,
) -> Result<String, DbError> {
    let year: i64 = sale_date
        .get(..4)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| DbError::Business("Data sprzedaży".into()))?;
    let n: i64 = conn.query_row(
        "INSERT INTO reverse_counters (year, last_n) VALUES (?1, 1)
         ON CONFLICT(year) DO UPDATE SET last_n = last_n + 1
         RETURNING last_n",
        [year],
        |row| row.get(0),
    )?;
    let warehouse = crate::db::warehouse_doc_token(conn, location_id)?;
    Ok(format!("PR {n}/{warehouse}/{year}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::products::insert_product;
    use crate::db::Database;
    use crate::validation::sale::SaleLineInput;
    use crate::validation::{
        validate_inventory_create, validate_product_input, validate_sale_input, CustomerDraft,
        InventoryCreateInput, ProductInput, SaleInput,
    };
    use crate::db::inventory::{allocate_instance_number, insert_item};

    fn seed_item(conn: &Connection) -> i64 {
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
        )
        .unwrap();
        let number = allocate_instance_number(conn, product_id).unwrap();
        let input = validate_inventory_create(&InventoryCreateInput {
            product_id,
            purchase_price_grosze: 10_000,
            purchase_date: Some("2024-01-01".into()),
            purchase_source: None,
            condition_label: None,
            market_value_grosze: 12_000,
            location_id: None,
            status: Some("IN_STOCK".into()),
            notes: None,
        })
        .unwrap();
        insert_item(conn, &input, &number).unwrap()
    }

    fn seed_customer(conn: &Connection) -> i64 {
        crate::db::customers::insert_customer(
            conn,
            &CustomerDraft {
                name: "Jan Kupujący".into(),
                ..Default::default()
            },
        )
        .unwrap()
    }

    fn sale_input(item_id: i64, customer_id: i64, date: &str, price: i64) -> SaleInput {
        SaleInput {
            inventory_item_id: item_id,
            sale_date: date.into(),
            channel: Some("OLX".into()),
            sale_price_grosze: price,
            commission_grosze: 0,
            shipping_cost_grosze: 0,
            packaging_cost_grosze: 0,
            other_costs_grosze: 0,
            notes: None,
            customer_id: Some(customer_id),
            customer: None,
            gift_inventory_item_ids: vec![],
            extra_items: vec![],
            payment_method: None,
            shipping_method: None,
            sale_kind: None,
            shipping_charged_grosze: 0,
        }
    }

    #[test]
    fn sale_keeps_a_second_paid_item() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let first = seed_item(conn);
            let product_id: i64 = conn.query_row(
                "SELECT product_id FROM inventory_items WHERE id = ?1",
                [first],
                |row| row.get(0),
            )?;
            let number = allocate_instance_number(conn, product_id).unwrap();
            let second = insert_item(
                conn,
                &validate_inventory_create(&InventoryCreateInput {
                    product_id,
                    purchase_price_grosze: 10_000,
                    purchase_date: Some("2024-01-01".into()),
                    purchase_source: None,
                    condition_label: None,
                    market_value_grosze: 12_000,
                    location_id: None,
                    status: Some("IN_STOCK".into()),
                    notes: None,
                })
                .unwrap(),
                &number,
            )
            .unwrap();
            let customer_id = seed_customer(conn);
            let mut input = sale_input(first, customer_id, "2024-09-01", 20_000);
            input.extra_items.push(SaleLineInput {
                inventory_item_id: second,
                sale_price_grosze: 5_000,
            });
            let sale_id = create_sale(conn, &validate_sale_input(&input).unwrap())?;
            let detail = get_sale(conn, sale_id)?.expect("sale");
            assert_eq!(detail.sale.item_count, 2);
            assert_eq!(detail.sale.sale_price_grosze, 25_000);
            assert_eq!(detail.sale.result_grosze, 5_000);
            assert!(detail.gifts.is_empty());
            assert_eq!(detail.lines.len(), 2);
            assert_eq!(detail.lines[0].sale_price_grosze, 20_000);
            assert_eq!(detail.lines[1].sale_price_grosze, 5_000);
            let mut corrected = sale_input(first, customer_id, "2024-09-02", 22_000);
            corrected.extra_items.push(SaleLineInput {
                inventory_item_id: second,
                sale_price_grosze: 7_000,
            });
            update_sale(conn, sale_id, &validate_sale_input(&corrected).unwrap())?;
            let after = get_sale(conn, sale_id)?.expect("sale");
            assert_eq!(after.lines[0].sale_price_grosze, 22_000);
            assert_eq!(after.lines[1].sale_price_grosze, 7_000);
            assert_eq!(after.sale.sale_price_grosze, 29_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn sale_marks_item_sold_and_blocks_resale() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let item_id = seed_item(conn);
            let customer_id = seed_customer(conn);
            let input = validate_sale_input(&SaleInput {
                inventory_item_id: item_id,
                sale_date: "2024-09-01".into(),
                channel: Some("OLX".into()),
                sale_price_grosze: 25_000,
                commission_grosze: 2_500,
                shipping_cost_grosze: 1_000,
                packaging_cost_grosze: 200,
                other_costs_grosze: 300,
                notes: None,
                customer_id: Some(customer_id),
                customer: None,
                gift_inventory_item_ids: vec![],
            extra_items: vec![],
            payment_method: None,
            shipping_method: None,
            sale_kind: None,
            shipping_charged_grosze: 0,
            })
            .unwrap();

            let sale_id = create_sale(conn, &input)?;
            let detail = get_sale(conn, sale_id)?.expect("sale");
            // 25000 - 10000 - 2500 - 1000 - 200 - 300 = 11000
            assert_eq!(detail.sale.result_grosze, 11_000);
            assert_eq!(detail.sale.instance_number, "75301.1");
            assert_eq!(detail.sale.issue_number.as_deref(), Some("WZ 1/0/2024"));
            assert_eq!(detail.sale.customer_name.as_deref(), Some("Jan Kupujący"));

            let status: String = conn.query_row(
                "SELECT status FROM inventory_items WHERE id = ?1",
                [item_id],
                |row| row.get(0),
            )?;
            assert_eq!(status, "SOLD");

            let err = create_sale(conn, &input).unwrap_err();
            assert!(matches!(err, DbError::Business(_)));

            let movements: i64 = conn.query_row(
                "SELECT COUNT(*) FROM stock_movements WHERE movement_type = 'SALE' AND reference_id = ?1",
                [sale_id],
                |row| row.get(0),
            )?;
            assert_eq!(movements, 1);

            let listed = list_sales(conn, 10)?;
            assert_eq!(listed.len(), 1);

            let corrected = validate_sale_input(&SaleInput {
                inventory_item_id: item_id,
                sale_date: "2024-09-02".into(),
                channel: Some("Allegro".into()),
                sale_price_grosze: 30_000,
                commission_grosze: 2_000,
                shipping_cost_grosze: 0,
                packaging_cost_grosze: 0,
                other_costs_grosze: 0,
                notes: Some("korekta".into()),
                customer_id: Some(customer_id),
                customer: None,
                gift_inventory_item_ids: vec![],
            extra_items: vec![],
            payment_method: None,
            shipping_method: None,
            sale_kind: None,
            shipping_charged_grosze: 0,
            })
            .unwrap();
            update_sale(conn, sale_id, &corrected)?;
            let after_edit = get_sale(conn, sale_id)?.expect("sale");
            assert_eq!(after_edit.sale.sale_price_grosze, 30_000);
            // 30000 - 10000 - 2000 = 18000
            assert_eq!(after_edit.sale.result_grosze, 18_000);

            undo_sale(conn, sale_id)?;
            let undone = get_sale(conn, sale_id)?.expect("pr");
            assert!(undone.sale.reversed_at.is_some());
            assert_eq!(undone.sale.reverse_number.as_deref(), Some("PR 1/0/2024"));
            let status_after: String = conn.query_row(
                "SELECT status FROM inventory_items WHERE id = ?1",
                [item_id],
                |row| row.get(0),
            )?;
            assert_eq!(status_after, "IN_STOCK");
            assert_eq!(list_sales(conn, 10)?.len(), 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn issue_number_does_not_reuse_after_undo() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let item_id = seed_item(conn);
            let customer_id = seed_customer(conn);
            let first = validate_sale_input(&sale_input(item_id, customer_id, "2026-01-10", 12_000))
                .unwrap();
            let sale_id = create_sale(conn, &first)?;
            let one = get_sale(conn, sale_id)?.expect("sale");
            assert_eq!(one.sale.issue_number.as_deref(), Some("WZ 1/0/2026"));
            undo_sale(conn, sale_id)?;
            let again = validate_sale_input(&sale_input(item_id, customer_id, "2026-03-01", 13_000))
                .unwrap();
            let sale_id2 = create_sale(conn, &again)?;
            let two = get_sale(conn, sale_id2)?.expect("sale2");
            assert_eq!(two.sale.issue_number.as_deref(), Some("WZ 2/0/2026"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn undo_restores_each_item_previous_status() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let first = seed_item(conn);
            let product_id: i64 = conn.query_row(
                "SELECT product_id FROM inventory_items WHERE id = ?1",
                [first],
                |row| row.get(0),
            )?;
            let number = allocate_instance_number(conn, product_id).unwrap();
            let second = insert_item(
                conn,
                &validate_inventory_create(&InventoryCreateInput {
                    product_id,
                    purchase_price_grosze: 10_000,
                    purchase_date: Some("2024-01-01".into()),
                    purchase_source: None,
                    condition_label: None,
                    market_value_grosze: 12_000,
                    location_id: None,
                    status: Some("RESERVED".into()),
                    notes: None,
                })
                .unwrap(),
                &number,
            )
            .unwrap();
            let customer_id = seed_customer(conn);
            let mut input = sale_input(first, customer_id, "2024-09-01", 20_000);
            input.extra_items.push(SaleLineInput {
                inventory_item_id: second,
                sale_price_grosze: 5_000,
            });
            let sale_id = create_sale(conn, &validate_sale_input(&input).unwrap())?;
            undo_sale(conn, sale_id)?;
            let first_status: String = conn.query_row(
                "SELECT status FROM inventory_items WHERE id = ?1",
                [first],
                |row| row.get(0),
            )?;
            let second_status: String = conn.query_row(
                "SELECT status FROM inventory_items WHERE id = ?1",
                [second],
                |row| row.get(0),
            )?;
            assert_eq!(first_status, "IN_STOCK");
            assert_eq!(second_status, "RESERVED");
            Ok(())
        })
        .unwrap();
    }
}
