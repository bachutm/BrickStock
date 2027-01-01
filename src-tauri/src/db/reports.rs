use super::purchases::{self, PurchaseSummary};
use super::sales::{self, SaleSummary};
use super::DbError;

/// Wirtualny magazyn Wanted w raportach (nie ma wiersza w `locations`).
pub const WANTED_WAREHOUSE_ID: i64 = -1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PriceSource {
    Stored,
    Bricklink,
    Brickowl,
}

impl PriceSource {
    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(|v| v.trim().to_ascii_lowercase()).as_deref() {
            Some("bricklink") => Self::Bricklink,
            Some("brickowl") => Self::Brickowl,
            _ => Self::Stored,
        }
    }
}
use lego_domain::ItemStatus;
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardStats {
    pub product_count: i64,
    pub in_warehouse_count: i64,
    pub sold_count: i64,
    pub stock_purchase_value_grosze: i64,
    pub stock_market_value_grosze: i64,
    pub unrealized_spread_grosze: i64,
    pub realized_profit_grosze: i64,
    pub recent_purchases: Vec<PurchaseSummary>,
    pub recent_sales: Vec<SaleSummary>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinancialReport {
    pub location_id: Option<i64>,
    pub location_name: Option<String>,
    pub stock_purchase_value_grosze: i64,
    pub stock_market_value_grosze: i64,
    pub unrealized_spread_grosze: i64,
    pub realized_profit_grosze: i64,
    pub sales_count: i64,
    pub sales_revenue_grosze: i64,
    pub sales_commission_grosze: i64,
    pub sales_shipping_grosze: i64,
    pub sales_packaging_grosze: i64,
    pub sales_other_grosze: i64,
    pub in_warehouse_count: i64,
    pub sold_count: i64,
    pub by_channel: Vec<ChannelStat>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WarehouseReportRow {
    pub location_id: Option<i64>,
    pub location_name: String,
    pub in_warehouse_count: i64,
    pub sold_count: i64,
    pub stock_purchase_value_grosze: i64,
    pub stock_market_value_grosze: i64,
    pub unrealized_spread_grosze: i64,
    pub realized_profit_grosze: i64,
    pub sales_count: i64,
    pub sales_revenue_grosze: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelStat {
    pub channel: String,
    pub sales_count: i64,
    pub revenue_grosze: i64,
    pub result_grosze: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StockMovementRow {
    pub id: i64,
    pub inventory_item_id: i64,
    pub instance_number: String,
    pub product_sku: String,
    pub product_name: String,
    pub movement_type: String,
    pub from_status: Option<String>,
    pub to_status: Option<String>,
    pub from_location_id: Option<i64>,
    pub from_location_name: Option<String>,
    pub to_location_id: Option<i64>,
    pub to_location_name: Option<String>,
    pub reference_type: Option<String>,
    pub reference_id: Option<i64>,
    pub is_csv_import: bool,
    pub note: Option<String>,
    pub created_at: String,
    #[serde(default)]
    pub doc_number: Option<String>,
}

pub fn dashboard_stats(
    conn: &Connection,
    location_id: Option<i64>,
) -> Result<DashboardStats, DbError> {
    let product_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?;
    let scope = match location_id {
        Some(id) => LocationScope::Location(id),
        None => LocationScope::All,
    };
    let counts = stock_counts(conn, scope)?;
    let values = stock_values(conn, scope, PriceSource::Stored)?;
    let realized_profit_grosze: i64 = conn.query_row(
        "SELECT COALESCE(SUM(si.result_grosze), 0)
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE s.reversed_at IS NULL",
        [],
        |row| row.get(0),
    )?;
    let unrealized_spread_grosze = values.spread_grosze;

    Ok(DashboardStats {
        product_count,
        in_warehouse_count: counts.in_warehouse,
        sold_count: counts.sold,
        stock_purchase_value_grosze: values.purchase_grosze,
        stock_market_value_grosze: values.market_grosze,
        unrealized_spread_grosze,
        realized_profit_grosze,
        recent_purchases: purchases::list_purchases(conn, 5)?,
        recent_sales: sales::list_sales(conn, 5)?,
    })
}

pub fn financial_report(
    conn: &Connection,
    location_id: Option<i64>,
    price_source: PriceSource,
) -> Result<FinancialReport, DbError> {
    if location_id == Some(WANTED_WAREHOUSE_ID) {
        return wanted_financial_report(conn, price_source);
    }

    let location_name = match location_id {
        Some(id) => {
            let name: Option<String> = conn
                .query_row(
                    &format!(
                        "SELECT {} FROM locations l WHERE l.id = ?1",
                        crate::db::locations::location_label_expr("l")
                    ),
                    [id],
                    |row| row.get(0),
                )
                .optional()?;
            if name.is_none() {
                return Err(DbError::Business(format!("Nie znaleziono magazynu #{id}")));
            }
            name
        }
        None => None,
    };

    let scope = match location_id {
        Some(id) => LocationScope::Location(id),
        None => LocationScope::All,
    };
    let counts = stock_counts(conn, scope)?;
    let values = stock_values(conn, scope, price_source)?;
    let unrealized_spread_grosze = values.spread_grosze;

    let sales = sales_stats(conn, scope)?;
    let by_channel = channel_stats(conn, scope)?;

    Ok(FinancialReport {
        location_id,
        location_name,
        stock_purchase_value_grosze: values.purchase_grosze,
        stock_market_value_grosze: values.market_grosze,
        unrealized_spread_grosze,
        realized_profit_grosze: sales.realized_profit_grosze,
        sales_count: sales.sales_count,
        sales_revenue_grosze: sales.sales_revenue_grosze,
        sales_commission_grosze: sales.commission_grosze,
        sales_shipping_grosze: sales.shipping_grosze,
        sales_packaging_grosze: sales.packaging_grosze,
        sales_other_grosze: sales.other_grosze,
        in_warehouse_count: counts.in_warehouse,
        sold_count: counts.sold,
        by_channel,
    })
}

pub fn warehouse_reports(
    conn: &Connection,
    price_source: PriceSource,
) -> Result<Vec<WarehouseReportRow>, DbError> {
    let mut out = Vec::new();
    let label = crate::db::locations::location_label_expr("l");
    let mut stmt = conn.prepare(&format!(
        "SELECT l.id, {label} FROM locations l ORDER BY l.code COLLATE NOCASE ASC, l.name COLLATE NOCASE ASC",
    ))?;
    let locations = stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    for location in locations {
        let (id, name) = location?;
        out.push(warehouse_row(
            conn,
            Some(id),
            name,
            LocationScope::Location(id),
            price_source,
        )?);
    }

    let null_counts = stock_counts(conn, LocationScope::Unassigned)?;
    let null_sales = sales_stats(conn, LocationScope::Unassigned)?;
    if null_counts.in_warehouse > 0 || null_counts.sold > 0 || null_sales.sales_count > 0 {
        out.push(warehouse_row(
            conn,
            None,
            "Bez magazynu".into(),
            LocationScope::Unassigned,
            price_source,
        )?);
    }
    out.push(wanted_warehouse_row(conn, price_source)?);
    Ok(out)
}

fn wanted_financial_report(
    conn: &Connection,
    price_source: PriceSource,
) -> Result<FinancialReport, DbError> {
    let row = wanted_warehouse_row(conn, price_source)?;
    Ok(FinancialReport {
        location_id: Some(WANTED_WAREHOUSE_ID),
        location_name: Some(row.location_name),
        stock_purchase_value_grosze: row.stock_purchase_value_grosze,
        stock_market_value_grosze: row.stock_market_value_grosze,
        unrealized_spread_grosze: row.unrealized_spread_grosze,
        realized_profit_grosze: row.realized_profit_grosze,
        sales_count: row.sales_count,
        sales_revenue_grosze: row.sales_revenue_grosze,
        sales_commission_grosze: 0,
        sales_shipping_grosze: 0,
        sales_packaging_grosze: 0,
        sales_other_grosze: 0,
        in_warehouse_count: row.in_warehouse_count,
        sold_count: row.sold_count,
        by_channel: Vec::new(),
    })
}

fn wanted_warehouse_row(
    conn: &Connection,
    price_source: PriceSource,
) -> Result<WarehouseReportRow, DbError> {
    let market_col = match price_source {
        PriceSource::Brickowl => "bo_price_grosze",
        _ => "bl_price_grosze",
    };
    let sql = format!(
        "SELECT COALESCE(SUM(wanted_qty), 0),
                COALESCE(SUM(wanted_price_grosze * wanted_qty), 0),
                COALESCE(SUM({market_col} * wanted_qty), 0)
         FROM products WHERE wanted = 1"
    );
    let (count, planned, bl): (i64, i64, i64) = conn.query_row(&sql, [], |row| {
        Ok((row.get(0)?, row.get(1)?, row.get(2)?))
    })?;
    Ok(WarehouseReportRow {
        location_id: Some(WANTED_WAREHOUSE_ID),
        location_name: "Lista życzeń".into(),
        in_warehouse_count: count,
        sold_count: 0,
        stock_purchase_value_grosze: planned,
        stock_market_value_grosze: bl,
        unrealized_spread_grosze: 0,
        realized_profit_grosze: 0,
        sales_count: 0,
        sales_revenue_grosze: 0,
    })
}

fn warehouse_row(
    conn: &Connection,
    location_id: Option<i64>,
    location_name: String,
    scope: LocationScope,
    price_source: PriceSource,
) -> Result<WarehouseReportRow, DbError> {
    let counts = stock_counts(conn, scope)?;
    let values = stock_values(conn, scope, price_source)?;
    let sales = sales_stats(conn, scope)?;
    let unrealized_spread_grosze = values.spread_grosze;
    Ok(WarehouseReportRow {
        location_id,
        location_name,
        in_warehouse_count: counts.in_warehouse,
        sold_count: counts.sold,
        stock_purchase_value_grosze: values.purchase_grosze,
        stock_market_value_grosze: values.market_grosze,
        unrealized_spread_grosze,
        realized_profit_grosze: sales.realized_profit_grosze,
        sales_count: sales.sales_count,
        sales_revenue_grosze: sales.sales_revenue_grosze,
    })
}

pub fn list_stock_movements(
    conn: &Connection,
    limit: i64,
    inventory_item_id: Option<i64>,
) -> Result<Vec<StockMovementRow>, DbError> {
    let from_label = crate::db::locations::location_label_expr("fl");
    let to_label = crate::db::locations::location_label_expr("tl");
    let mut sql = format!(
        "SELECT m.id, m.inventory_item_id, i.instance_number, p.sku, p.name, m.movement_type,
                m.from_status, m.to_status, m.from_location_id, {from_label}, m.to_location_id, {to_label},
                m.reference_type, m.reference_id,
                CASE
                  WHEN m.reference_type = 'purchase'
                       AND (purch.order_number LIKE 'IMPORT-%' OR purch.order_number LIKE 'CSV %' OR purch.order_number LIKE 'XML %')
                  THEN 1 ELSE 0
                END AS is_csv_import,
                m.note, m.created_at,
                CASE
                  WHEN m.reference_type = 'purchase' THEN purch.order_number
                  WHEN m.movement_type = 'SALE' THEN sale.issue_number
                  WHEN m.reference_type = 'sale_undo' THEN sale.reverse_number
                  WHEN m.reference_type = 'stocktake' THEN st.doc_number
                  ELSE NULL
                END AS doc_number
         FROM stock_movements m
         JOIN inventory_items i ON i.id = m.inventory_item_id
         JOIN products p ON p.id = i.product_id
         LEFT JOIN locations fl ON fl.id = m.from_location_id
         LEFT JOIN locations tl ON tl.id = m.to_location_id
         LEFT JOIN purchases purch
           ON m.reference_type = 'purchase' AND purch.id = m.reference_id
         LEFT JOIN sales sale
           ON sale.id = m.reference_id
          AND m.reference_type IN ('sale', 'sale_undo', 'sale_edit')
         LEFT JOIN stocktakes st
           ON m.reference_type = 'stocktake' AND st.id = m.reference_id
         WHERE (m.reference_type IS NULL OR m.reference_type != 'stocktake' OR IFNULL(st.status, '') != 'cancelled')",
    );
    let mut values: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();
    if let Some(item_id) = inventory_item_id {
        sql.push_str(" AND m.inventory_item_id = ?");
        values.push(Box::new(item_id));
    }
    sql.push_str(" ORDER BY m.created_at DESC, m.id DESC LIMIT ?");
    values.push(Box::new(limit));

    let mut stmt = conn.prepare(&sql)?;
    let params_refs: Vec<&dyn rusqlite::types::ToSql> = values.iter().map(|v| v.as_ref()).collect();
    let rows = stmt.query_map(params_refs.as_slice(), |row| {
        let is_csv: i64 = row.get(14)?;
        Ok(StockMovementRow {
            id: row.get(0)?,
            inventory_item_id: row.get(1)?,
            instance_number: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            product_sku: row.get(3)?,
            product_name: row.get(4)?,
            movement_type: row.get(5)?,
            from_status: row.get(6)?,
            to_status: row.get(7)?,
            from_location_id: row.get(8)?,
            from_location_name: row.get(9)?,
            to_location_id: row.get(10)?,
            to_location_name: row.get(11)?,
            reference_type: row.get(12)?,
            reference_id: row.get(13)?,
            is_csv_import: is_csv != 0,
            note: row.get(15)?,
            created_at: row.get(16)?,
            doc_number: row.get(17)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn delete_stock_movement(conn: &Connection, id: i64) -> Result<bool, DbError> {
    let changed = conn.execute("DELETE FROM stock_movements WHERE id = ?1", [id])?;
    Ok(changed > 0)
}

pub fn update_market_value(
    conn: &Connection,
    inventory_item_id: i64,
    market_value_grosze: i64,
    note: Option<&str>,
) -> Result<(), DbError> {
    if market_value_grosze < 0 {
        return Err(DbError::Business(
            "Wartość rynkowa nie może być ujemna".into(),
        ));
    }

    let (status, current): (String, i64) = conn.query_row(
        "SELECT status, market_value_grosze FROM inventory_items WHERE id = ?1",
        [inventory_item_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    let parsed = ItemStatus::parse(&status)
        .ok_or_else(|| DbError::Business(format!("Nieprawidłowy status: {status}")))?;
    if parsed == ItemStatus::Sold {
        return Err(DbError::Business(
            "Nie można wyceniać sprzedanego egzemplarza".into(),
        ));
    }
    if parsed == ItemStatus::Missing {
        return Err(DbError::Business(
            "Nie można wyceniać brakującego egzemplarza".into(),
        ));
    }

    if current == market_value_grosze {
        return Ok(());
    }

    let effective_note = note.unwrap_or("aktualizacja wyceny rynkowej");

    conn.execute(
        "UPDATE inventory_items
         SET market_value_grosze = ?1, updated_at = datetime('now')
         WHERE id = ?2",
        rusqlite::params![market_value_grosze, inventory_item_id],
    )?;
    conn.execute(
        "INSERT INTO price_history (inventory_item_id, market_value_grosze, note)
         VALUES (?1, ?2, ?3)",
        rusqlite::params![
            inventory_item_id,
            market_value_grosze,
            effective_note
        ],
    )?;
    // Żeby "Historia" pokazywała całą aktywność również od strony wycen.
    conn.execute(
        "INSERT INTO stock_movements (
            inventory_item_id, movement_type,
            reference_type, reference_id, note
         ) VALUES (?1, 'ADJUSTMENT', 'market_value', ?1, ?2)",
        rusqlite::params![inventory_item_id, effective_note],
    )?;
    Ok(())
}

#[derive(Clone, Copy)]
enum LocationScope {
    All,
    Location(i64),
    Unassigned,
}

struct StockCounts {
    in_warehouse: i64,
    sold: i64,
}

struct StockValues {
    purchase_grosze: i64,
    market_grosze: i64,
    spread_grosze: i64,
}

struct SalesStats {
    realized_profit_grosze: i64,
    sales_count: i64,
    sales_revenue_grosze: i64,
    commission_grosze: i64,
    shipping_grosze: i64,
    packaging_grosze: i64,
    other_grosze: i64,
}

fn location_clause(scope: LocationScope, alias: &str) -> (String, Option<i64>) {
    match scope {
        LocationScope::All => (String::new(), None),
        LocationScope::Location(id) => (format!(" AND {alias}.location_id = ?"), Some(id)),
        LocationScope::Unassigned => (format!(" AND {alias}.location_id IS NULL"), None),
    }
}

fn stock_counts(conn: &Connection, scope: LocationScope) -> Result<StockCounts, DbError> {
    let (clause, param) = location_clause(scope, "inventory_items");
    let in_sql = format!(
        "SELECT COUNT(*) FROM inventory_items WHERE status IN ('IN_STOCK', 'RESERVED'){clause}"
    );
    let sold_sql =
        format!("SELECT COUNT(*) FROM inventory_items WHERE status = 'SOLD'{clause}");
    let in_warehouse: i64 = match param {
        Some(id) => conn.query_row(&in_sql, [id], |row| row.get(0))?,
        None => conn.query_row(&in_sql, [], |row| row.get(0))?,
    };
    let sold: i64 = match param {
        Some(id) => conn.query_row(&sold_sql, [id], |row| row.get(0))?,
        None => conn.query_row(&sold_sql, [], |row| row.get(0))?,
    };
    Ok(StockCounts {
        in_warehouse,
        sold,
    })
}

fn stock_values(
    conn: &Connection,
    scope: LocationScope,
    price_source: PriceSource,
) -> Result<StockValues, DbError> {
    let (clause, param) = location_clause(scope, "inventory_items");
    let market = match price_source {
        PriceSource::Bricklink => {
            "COALESCE(products.bl_price_grosze, inventory_items.market_value_grosze)"
        }
        PriceSource::Brickowl => {
            "COALESCE(products.bo_price_grosze, inventory_items.market_value_grosze)"
        }
        PriceSource::Stored => "inventory_items.market_value_grosze",
    };
    // Confirmed sales beat the stored valuation. No max yet: keep the market price.
    let profit = format!(
        "CASE WHEN MAX(IFNULL(products.bl_max_price_grosze, 0), IFNULL(products.bo_max_price_grosze, 0)) > 0
              THEN MAX(IFNULL(products.bl_max_price_grosze, 0), IFNULL(products.bo_max_price_grosze, 0))
              ELSE ({market}) END"
    );
    let sql = format!(
        "SELECT COALESCE(SUM(CASE
                    WHEN inventory_items.purchase_price_grosze > 0 OR inventory_items.received_free = 1
                    THEN inventory_items.purchase_price_grosze ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ({market}) > 0 THEN ({market}) ELSE 0 END), 0),
                COALESCE(SUM(CASE
                    WHEN ({profit}) > 0
                     AND (inventory_items.purchase_price_grosze > 0 OR inventory_items.received_free = 1)
                    THEN ({profit}) - inventory_items.purchase_price_grosze ELSE 0 END), 0)
         FROM inventory_items
         JOIN products ON products.id = inventory_items.product_id
         WHERE inventory_items.status IN ('IN_STOCK', 'RESERVED'){clause}"
    );
    let (purchase_grosze, market_grosze, spread_grosze): (i64, i64, i64) = match param {
        Some(id) => conn.query_row(&sql, [id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?,
        None => conn.query_row(&sql, [], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?,
    };
    Ok(StockValues {
        purchase_grosze,
        market_grosze,
        spread_grosze,
    })
}

fn sales_stats(conn: &Connection, scope: LocationScope) -> Result<SalesStats, DbError> {
    let (clause, param) = location_clause(scope, "i");
    let sql = format!(
        "SELECT COALESCE(SUM(si.result_grosze), 0),
                COUNT(*),
                COALESCE(SUM(si.sale_price_grosze), 0),
                COALESCE(SUM(si.commission_grosze), 0),
                COALESCE(SUM(si.shipping_cost_grosze), 0),
                COALESCE(SUM(si.packaging_cost_grosze), 0),
                COALESCE(SUM(si.other_costs_grosze), 0)
         FROM sale_items si
         JOIN inventory_items i ON i.id = si.inventory_item_id
         JOIN sales s ON s.id = si.sale_id
         WHERE s.reversed_at IS NULL{clause}"
    );
    let row_vals = |row: &rusqlite::Row<'_>| {
        Ok((
            row.get(0)?,
            row.get(1)?,
            row.get(2)?,
            row.get(3)?,
            row.get(4)?,
            row.get(5)?,
            row.get(6)?,
        ))
    };
    let (
        realized_profit_grosze,
        sales_count,
        sales_revenue_grosze,
        commission_grosze,
        shipping_grosze,
        packaging_grosze,
        other_grosze,
    ): (i64, i64, i64, i64, i64, i64, i64) = match param {
        Some(id) => conn.query_row(&sql, [id], row_vals)?,
        None => conn.query_row(&sql, [], row_vals)?,
    };
    Ok(SalesStats {
        realized_profit_grosze,
        sales_count,
        sales_revenue_grosze,
        commission_grosze,
        shipping_grosze,
        packaging_grosze,
        other_grosze,
    })
}

fn channel_stats(conn: &Connection, scope: LocationScope) -> Result<Vec<ChannelStat>, DbError> {
    let (clause, param) = location_clause(scope, "i");
    let sql = format!(
        "SELECT COALESCE(NULLIF(TRIM(s.channel), ''), 'bez kanału') AS channel,
                COUNT(*) AS sales_count,
                COALESCE(SUM(si.sale_price_grosze), 0) AS revenue,
                COALESCE(SUM(si.result_grosze), 0) AS result
         FROM sales s
         JOIN sale_items si ON si.sale_id = s.id
         JOIN inventory_items i ON i.id = si.inventory_item_id
         WHERE s.reversed_at IS NULL{clause}
         GROUP BY channel
         ORDER BY result DESC, channel ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let map_row = |row: &rusqlite::Row<'_>| {
        Ok(ChannelStat {
            channel: row.get(0)?,
            sales_count: row.get(1)?,
            revenue_grosze: row.get(2)?,
            result_grosze: row.get(3)?,
        })
    };
    let mut by_channel = Vec::new();
    if let Some(id) = param {
        for row in stmt.query_map([id], map_row)? {
            by_channel.push(row?);
        }
    } else {
        for row in stmt.query_map([], map_row)? {
            by_channel.push(row?);
        }
    }
    Ok(by_channel)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinanceMonth {
    pub month: String,
    pub purchase_grosze: i64,
    pub revenue_grosze: i64,
    pub result_grosze: i64,
    pub order_count: i64,
    pub item_count: i64,
    pub customer_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerChart {
    pub name: String,
    pub country: Option<String>,
    pub order_count: i64,
    pub revenue_grosze: i64,
}

pub fn finance_series(conn: &Connection, range: Option<&str>) -> Result<Vec<FinanceMonth>, DbError> {
    let range = range.unwrap_or("12m");
    let mut months = Vec::new();
    if let Some(span) = range.strip_suffix('m').and_then(|value| value.parse::<i32>().ok()) {
        let span = span.clamp(1, 60);
        for back in (0..span).rev() {
            let month: String = conn.query_row(
                "SELECT strftime('%Y-%m', 'now', ?1)",
                [format!("-{back} months")],
                |row| row.get(0),
            )?;
            months.push(month);
        }
    } else if range == "prev" {
        let year: i32 = conn
            .query_row("SELECT strftime('%Y', 'now')", [], |row| row.get::<_, String>(0))?
            .parse()
            .unwrap_or(2026)
            - 1;
        for month in 1..=12 {
            months.push(format!("{year}-{month:02}"));
        }
    } else if range == "year" {
        let year: String = conn.query_row("SELECT strftime('%Y', 'now')", [], |row| row.get(0))?;
        let current: String = conn.query_row("SELECT strftime('%Y-%m', 'now')", [], |row| row.get(0))?;
        for month in 1..=12 {
            let label = format!("{year}-{month:02}");
            if label > current {
                break;
            }
            months.push(label);
        }
    } else if range == "all" {
        let start: Option<String> = conn.query_row(
            "SELECT MIN(month) FROM (
                SELECT substr(purchase_date, 1, 7) AS month FROM inventory_items WHERE purchase_date IS NOT NULL
                UNION ALL
                SELECT substr(sale_date, 1, 7) FROM sales
             )",
            [],
            |row| row.get(0),
        )?;
        let current: String = conn.query_row("SELECT strftime('%Y-%m', 'now')", [], |row| row.get(0))?;
        if let Some(mut cursor) = start.filter(|value| value.len() == 7) {
            while cursor <= current {
                months.push(cursor.clone());
                let year: i32 = cursor[0..4].parse().unwrap_or(2026);
                let month: i32 = cursor[5..7].parse().unwrap_or(1);
                cursor = if month == 12 {
                    format!("{}-01", year + 1)
                } else {
                    format!("{year}-{:02}", month + 1)
                };
            }
        }
        if months.is_empty() {
            months.push(current);
        }
    } else if months.is_empty() {
        for back in (0..12).rev() {
            let month: String = conn.query_row(
                "SELECT strftime('%Y-%m', 'now', ?1)",
                [format!("-{back} months")],
                |row| row.get(0),
            )?;
            months.push(month);
        }
    }
    let mut purchases = std::collections::HashMap::new();
    let mut stmt = conn.prepare(
        "SELECT substr(purchase_date, 1, 7), COALESCE(SUM(purchase_price_grosze), 0)
         FROM inventory_items
         WHERE purchase_date IS NOT NULL
         GROUP BY 1",
    )?;
    for row in stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)))? {
        let (month, value) = row?;
        purchases.insert(month, value);
    }
    let mut sales = std::collections::HashMap::new();
    let mut stmt = conn.prepare(
        "SELECT substr(s.sale_date, 1, 7),
                COALESCE(SUM(si.sale_price_grosze), 0),
                COALESCE(SUM(si.result_grosze), 0),
                COUNT(DISTINCT s.id),
                COUNT(si.id),
                COUNT(DISTINCT s.customer_id)
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         GROUP BY 1",
    )?;
    for row in stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, i64>(3)?,
            row.get::<_, i64>(4)?,
            row.get::<_, i64>(5)?,
        ))
    })? {
        let (month, revenue, result, orders, items, customers) = row?;
        sales.insert(month, (revenue, result, orders, items, customers));
    }
    Ok(months
        .into_iter()
        .map(|month| {
            let (revenue, result, orders, items, customers) =
                sales.get(&month).copied().unwrap_or((0, 0, 0, 0, 0));
            FinanceMonth {
                purchase_grosze: purchases.get(&month).copied().unwrap_or(0),
                revenue_grosze: revenue,
                result_grosze: result,
                order_count: orders,
                item_count: items,
                customer_count: customers,
                month,
            }
        })
        .collect())
}

pub fn customer_chart(conn: &Connection) -> Result<Vec<CustomerChart>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT s.customer_id, COUNT(DISTINCT s.id), COALESCE(SUM(si.sale_price_grosze), 0)
         FROM sales s
         LEFT JOIN sale_items si ON si.sale_id = s.id
         GROUP BY s.customer_id
         ORDER BY 3 DESC
         LIMIT 8",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, Option<i64>>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut out = Vec::with_capacity(rows.len());
    for (customer_id, order_count, revenue) in rows {
        let (name, country) = match customer_id {
            Some(id) => {
                let customer = super::customers::get_customer(conn, id)?;
                let name = customer
                    .as_ref()
                    .map(|row| row.name.trim().to_string())
                    .filter(|name| !name.is_empty())
                    .unwrap_or_else(|| "—".into());
                (name, customer.and_then(|row| row.country))
            }
            None => ("—".into(), None),
        };
        out.push(CustomerChart {
            name,
            country,
            order_count,
            revenue_grosze: revenue,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::inventory::{allocate_instance_number, insert_item};
    use crate::db::products::insert_product;
    use crate::db::sales::create_sale;
    use crate::db::Database;
    use crate::validation::{
        validate_inventory_create, validate_product_input, validate_sale_input, CustomerDraft,
        InventoryCreateInput, ProductInput, SaleInput,
    };

    #[test]
    fn dashboard_separates_realized_and_unrealized() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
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

            let make_item = |conn: &Connection, cost: i64, market: i64| -> Result<i64, DbError> {
                let number = allocate_instance_number(conn, product_id)?;
                let input = validate_inventory_create(&InventoryCreateInput {
                    product_id,
                    purchase_price_grosze: cost,
                    purchase_date: Some("2024-01-01".into()),
                    purchase_source: None,
                    condition_label: None,
                    market_value_grosze: market,
                    location_id: None,
                    status: Some("IN_STOCK".into()),
                    notes: None,
                })
                .unwrap();
                insert_item(conn, &input, &number)
            };

            let sold_id = make_item(conn, 10_000, 12_000)?;
            make_item(conn, 5_000, 8_000)?; // stays in stock

            create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: sold_id,
                    sale_date: "2024-09-01".into(),
                    channel: Some("Allegro".into()),
                    sale_price_grosze: 20_000,
                    commission_grosze: 1_000,
                    shipping_cost_grosze: 500,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
                    notes: None,
                    customer_id: None,
                    customer: Some(CustomerDraft {
                        name: "Klient test".into(),
                        ..Default::default()
                    }),
                    gift_inventory_item_ids: vec![],
                    extra_items: vec![],
                    payment_method: None,
                    shipping_method: None,
                    sale_kind: None,
                    shipping_charged_grosze: 0,
                })
                .unwrap(),
            )?;

            let chart = customer_chart(conn)?;
            assert_eq!(chart.len(), 1);
            assert_eq!(chart[0].name, "Klient test");
            assert_eq!(chart[0].order_count, 1);
            assert_eq!(chart[0].revenue_grosze, 20_000);
            let stats = dashboard_stats(conn, None)?;
            assert_eq!(stats.in_warehouse_count, 1);
            assert_eq!(stats.sold_count, 1);
            assert_eq!(stats.stock_purchase_value_grosze, 5_000);
            assert_eq!(stats.stock_market_value_grosze, 8_000);
            assert_eq!(stats.unrealized_spread_grosze, 3_000);
            // 20000 - 10000 - 1000 - 500 = 8500
            assert_eq!(stats.realized_profit_grosze, 8_500);

            let report = financial_report(conn, None, PriceSource::Stored)?;
            assert_eq!(report.by_channel.len(), 1);
            assert_eq!(report.by_channel[0].result_grosze, 8_500);
            assert_eq!(report.sales_revenue_grosze, 20_000);
            assert_eq!(report.sales_commission_grosze, 1_000);
            assert_eq!(report.sales_shipping_grosze, 500);
            assert_eq!(report.sales_packaging_grosze, 0);
            assert_eq!(report.sales_other_grosze, 0);

            let err = update_market_value(conn, sold_id, 1, None).unwrap_err();
            assert!(matches!(err, DbError::Business(_)));

            let stock_id: i64 = conn.query_row(
                "SELECT id FROM inventory_items WHERE status = 'IN_STOCK'",
                [],
                |row| row.get(0),
            )?;
            update_market_value(conn, stock_id, 9_000, Some("test"))?;
            let stats2 = dashboard_stats(conn, None)?;
            assert_eq!(stats2.stock_market_value_grosze, 9_000);
            assert_eq!(stats2.unrealized_spread_grosze, 4_000);

            let zero_id = make_item(conn, 0, 7_000)?;
            let stats_zero = dashboard_stats(conn, None)?;
            assert_eq!(stats_zero.unrealized_spread_grosze, 4_000);
            assert_eq!(stats_zero.stock_purchase_value_grosze, 5_000);
            conn.execute(
                "UPDATE inventory_items SET received_free = 1 WHERE id = ?1",
                [zero_id],
            )?;
            let stats_free = dashboard_stats(conn, None)?;
            assert_eq!(stats_free.unrealized_spread_grosze, 11_000);

            crate::db::products::mark_wanted(conn, product_id, true, Some(4_200))?;
            let warehouses = warehouse_reports(conn, PriceSource::Stored)?;
            let wanted = warehouses
                .iter()
                .find(|row| row.location_id == Some(WANTED_WAREHOUSE_ID))
                .expect("wanted warehouse");
            assert_eq!(wanted.in_warehouse_count, 1);
            assert_eq!(wanted.stock_purchase_value_grosze, 4_200);
            assert_eq!(wanted.stock_market_value_grosze, 0);
            let wanted_report = financial_report(conn, Some(WANTED_WAREHOUSE_ID), PriceSource::Stored)?;
            assert_eq!(wanted_report.in_warehouse_count, 1);
            assert_eq!(wanted_report.stock_purchase_value_grosze, 4_200);

            conn.execute(
                "UPDATE products SET wanted_qty = 2 WHERE id = ?1",
                [product_id],
            )?;
            let wanted_qty = warehouse_reports(conn, PriceSource::Stored)?
                .into_iter()
                .find(|row| row.location_id == Some(WANTED_WAREHOUSE_ID))
                .expect("wanted warehouse");
            assert_eq!(wanted_qty.in_warehouse_count, 2);
            assert_eq!(wanted_qty.stock_purchase_value_grosze, 8_400);
            let wanted_qty_report =
                financial_report(conn, Some(WANTED_WAREHOUSE_ID), PriceSource::Stored)?;
            assert_eq!(wanted_qty_report.in_warehouse_count, 2);
            assert_eq!(wanted_qty_report.stock_purchase_value_grosze, 8_400);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn unrealized_profit_uses_six_month_sale_max() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let product_id = insert_product(
                conn,
                &validate_product_input(&ProductInput {
                    sku: "75192".into(),
                    name: "Falcon".into(),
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
            insert_item(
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
            )?;
            conn.execute(
                "UPDATE products SET bl_max_price_grosze = 18000, bo_max_price_grosze = 15000 WHERE id = ?1",
                [product_id],
            )?;
            let stats = dashboard_stats(conn, None)?;
            assert_eq!(stats.stock_market_value_grosze, 12_000);
            assert_eq!(stats.unrealized_spread_grosze, 8_000);
            Ok(())
        })
        .unwrap();
    }
}
