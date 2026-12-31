//! Ewidencja DN: przychód należny ≠ podatkowy ≠ cash. Kwoty INTEGER grosze.

use super::settings::{get_setting, set_setting};
use super::DbError;
use lego_domain::{
    due_revenue_grosze, iso_year, limit_alert_level, limit_usage_pct, margin_bps,
    min_viable_price_grosze, quarter_of_iso_date, quarterly_limit_grosze, tax_income_grosze,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const ORIGIN_PL_KEY: &str = "origin_pl";
pub const ACCOUNTING_ENABLED_KEY: &str = "accounting_enabled";
pub const TAX_YEAR_KEY: &str = "tax_year";
pub const COST_METHOD_KEY: &str = "cost_method";
pub const BASE_CURRENCY_KEY: &str = "accounting_base_currency";
pub const PLATFORMS_KEY: &str = "sale_platforms";
pub const ALERTS_KEY: &str = "limit_alerts";
pub const BACKUPS_DIR_KEY: &str = "backups_dir";

pub const COST_CATEGORIES: &[&str] = &[
    "lego_sets",
    "packaging",
    "cartons",
    "protective",
    "bl_commission",
    "payment_fee",
    "shipping",
    "courier_label",
    "other",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingConfig {
    pub origin_pl: bool,
    pub accounting_enabled: bool,
    pub tax_year: i32,
    pub cost_method: String,
    pub base_currency: String,
    pub platforms: Vec<String>,
    pub alert_thresholds: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingConfigPatch {
    pub origin_pl: Option<bool>,
    pub accounting_enabled: Option<bool>,
    pub tax_year: Option<i32>,
    pub cost_method: Option<String>,
    pub base_currency: Option<String>,
    pub platforms: Option<Vec<String>>,
    pub alert_thresholds: Option<Vec<i64>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityLimit {
    pub id: i64,
    pub year: i32,
    pub min_wage_grosze: i64,
    pub multiplier_pct: i64,
    pub quarterly_limit_grosze: i64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityLimitInput {
    pub year: i32,
    pub min_wage_grosze: i64,
    pub multiplier_pct: i64,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingDashboard {
    pub from_date: String,
    pub to_date: String,
    pub due_revenue_grosze: i64,
    pub due_revenue_quarter_grosze: i64,
    pub tax_revenue_grosze: i64,
    pub cash_received_grosze: i64,
    pub tax_costs_grosze: i64,
    pub operating_costs_grosze: i64,
    pub tax_income_grosze: i64,
    pub warehouse_value_grosze: i64,
    pub warehouse_profit_grosze: i64,
    pub order_count: i64,
    pub sets_sold: i64,
    pub year_due_grosze: i64,
    pub year_tax_costs_grosze: i64,
    pub limit: ActivityLimit,
    pub usage_pct: i64,
    pub remaining_grosze: i64,
    pub alert_level: Option<i64>,
    pub ceidg_required: bool,
    pub quarter: u8,
    pub limit_year: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingSaleRow {
    pub id: i64,
    pub sale_id: Option<i64>,
    pub sale_date: String,
    pub payment_date: Option<String>,
    pub platform: String,
    pub order_number: Option<String>,
    pub buyer: Option<String>,
    pub sku: String,
    pub set_name: String,
    pub qty: i64,
    pub unit_price_grosze: i64,
    pub line_total_grosze: i64,
    pub shipping_charged_grosze: i64,
    pub payment_status: String,
    pub order_status: String,
    pub fulfilled_date: Option<String>,
    pub cash_received_grosze: i64,
    pub discount_grosze: i64,
    pub cancelled: bool,
    pub due_revenue_grosze: i64,
    pub tax_revenue_grosze: i64,
    pub sale_kind: String,
    pub refund_grosze: i64,
    pub buyer_shipping_grosze: i64,
    pub lines: Vec<AccountingDocLine>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingDocLine {
    pub sku: String,
    pub name: String,
    pub qty: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingSalePatch {
    pub payment_date: Option<String>,
    pub platform: Option<String>,
    pub order_number: Option<String>,
    pub buyer: Option<String>,
    pub shipping_charged_grosze: Option<i64>,
    pub payment_status: Option<String>,
    pub order_status: Option<String>,
    pub fulfilled_date: Option<String>,
    pub cash_received_grosze: Option<i64>,
    pub discount_grosze: Option<i64>,
    pub cancelled: Option<bool>,
    pub sale_kind: Option<String>,
    pub refund_grosze: Option<i64>,
    pub buyer_shipping_grosze: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingPurchaseRow {
    pub id: i64,
    pub purchase_id: Option<i64>,
    pub purchase_date: String,
    pub vendor: Option<String>,
    pub sku: Option<String>,
    pub set_name: Option<String>,
    pub ean: Option<String>,
    pub qty: i64,
    pub unit_cost_grosze: i64,
    pub line_total_grosze: i64,
    pub document_number: Option<String>,
    pub document_type: String,
    pub payment_date: Option<String>,
    pub tax_deductible: bool,
    pub stock_status: Option<String>,
    pub notes: Option<String>,
    pub lines: Vec<AccountingDocLine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingPurchasePatch {
    pub ean: Option<String>,
    pub document_number: Option<String>,
    pub document_type: Option<String>,
    pub payment_date: Option<String>,
    pub tax_deductible: Option<bool>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingCostRow {
    pub id: i64,
    pub incurred_date: String,
    pub category: String,
    pub amount_grosze: i64,
    pub currency: String,
    pub fx_rate_bps: Option<i64>,
    pub amount_pln_grosze: i64,
    pub vendor: Option<String>,
    pub document_number: Option<String>,
    pub description: Option<String>,
    pub sale_id: Option<i64>,
    pub settlement_status: String,
    pub tax_deductible: bool,
    pub paid_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingCostInput {
    pub incurred_date: String,
    pub category: String,
    pub amount_grosze: i64,
    pub currency: Option<String>,
    pub fx_rate_bps: Option<i64>,
    pub vendor: Option<String>,
    pub document_number: Option<String>,
    pub description: Option<String>,
    pub sale_id: Option<i64>,
    pub settlement_status: Option<String>,
    pub tax_deductible: Option<bool>,
    #[serde(default)]
    pub paid_date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitabilityRow {
    pub sku: String,
    pub name: String,
    pub purchase_grosze: i64,
    pub sale_grosze: i64,
    pub bl_commission_grosze: i64,
    pub payment_fee_grosze: i64,
    pub packaging_grosze: i64,
    pub shipping_grosze: i64,
    pub other_grosze: i64,
    pub gross_profit_grosze: i64,
    pub operating_profit_grosze: i64,
    pub margin_bps: Option<i64>,
    pub min_price_grosze: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceSimInput {
    pub sku: String,
    pub sale_price_grosze: i64,
    #[serde(default)]
    pub opts: ProfitabilityOpts,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitabilityOpts {
    pub platform: Option<String>,
    pub price_source: Option<String>,
    pub condition: Option<String>,
    pub purchase_grosze: Option<i64>,
    pub commission_grosze: Option<i64>,
    pub shipping_grosze: Option<i64>,
    pub packaging_grosze: Option<i64>,
    pub other_grosze: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformChannelSummary {
    pub channel: String,
    pub sales_count: i64,
    pub revenue_grosze: i64,
    pub commission_grosze: i64,
    pub shipping_grosze: i64,
    pub packaging_grosze: i64,
    pub other_grosze: i64,
    pub result_grosze: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pit36Report {
    pub year: i32,
    pub tax_revenue_grosze: i64,
    pub tax_costs_grosze: i64,
    pub tax_income_grosze: i64,
    pub costs_by_category: Vec<CategoryTotal>,
    pub sales: Vec<AccountingSaleRow>,
    pub purchases: Vec<AccountingPurchaseRow>,
    pub disclaimer: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryTotal {
    pub category: String,
    pub amount_grosze: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingDocRow {
    pub id: i64,
    pub doc_date: String,
    pub doc_type: String,
    pub amount_grosze: Option<i64>,
    pub file_path: String,
    pub original_name: Option<String>,
    pub sale_id: Option<i64>,
    pub purchase_id: Option<i64>,
    pub cost_id: Option<i64>,
    pub inventory_item_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingDocPreview {
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingDocInput {
    pub doc_date: String,
    pub doc_type: String,
    pub amount_grosze: Option<i64>,
    pub source_path: String,
    pub sale_id: Option<i64>,
    pub purchase_id: Option<i64>,
    pub cost_id: Option<i64>,
    #[serde(default)]
    pub inventory_item_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountingAuditRow {
    pub id: i64,
    pub entity_type: String,
    pub entity_id: i64,
    pub action: String,
    pub payload: Option<String>,
    pub created_at: String,
}

fn flag(raw: Option<String>) -> bool {
    matches!(
        raw.as_deref().map(str::trim),
        Some("1" | "true" | "yes" | "tak")
    )
}

pub fn get_config(conn: &Connection) -> Result<AccountingConfig, DbError> {
    let origin_pl = flag(get_setting(conn, ORIGIN_PL_KEY)?);
    let accounting_enabled = origin_pl && flag(get_setting(conn, ACCOUNTING_ENABLED_KEY)?);
    let tax_year = get_setting(conn, TAX_YEAR_KEY)?
        .and_then(|v| v.parse().ok())
        .unwrap_or(2026);
    let cost_method = get_setting(conn, COST_METHOD_KEY)?
        .filter(|v| v == "incurred" || v == "on_sale")
        .unwrap_or_else(|| "on_sale".into());
    let base_currency = get_setting(conn, BASE_CURRENCY_KEY)?.unwrap_or_else(|| "PLN".into());
    let platforms = get_setting(conn, PLATFORMS_KEY)?
        .map(|v| {
            v.split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .filter(|v: &Vec<String>| !v.is_empty())
        .unwrap_or_else(|| vec!["BrickLink".into(), "Allegro".into(), "inne".into()]);
    let alert_thresholds = get_setting(conn, ALERTS_KEY)?
        .map(|v| {
            v.split(',')
                .filter_map(|s| s.trim().parse().ok())
                .collect()
        })
        .filter(|v: &Vec<i64>| !v.is_empty())
        .unwrap_or_else(|| vec![50, 75, 90, 100]);
    Ok(AccountingConfig {
        origin_pl,
        accounting_enabled,
        tax_year,
        cost_method,
        base_currency,
        platforms,
        alert_thresholds,
    })
}

pub fn set_config(conn: &Connection, patch: &AccountingConfigPatch) -> Result<AccountingConfig, DbError> {
    if let Some(origin) = patch.origin_pl {
        set_setting(conn, ORIGIN_PL_KEY, if origin { "1" } else { "0" })?;
        if !origin {
            set_setting(conn, ACCOUNTING_ENABLED_KEY, "0")?;
        }
    }
    if let Some(enabled) = patch.accounting_enabled {
        let origin = patch
            .origin_pl
            .unwrap_or_else(|| flag(get_setting(conn, ORIGIN_PL_KEY).ok().flatten()));
        if enabled && !origin {
            return Err(DbError::Business(
                "Księgowość tylko gdy pochodzenie PL".into(),
            ));
        }
        set_setting(conn, ACCOUNTING_ENABLED_KEY, if enabled { "1" } else { "0" })?;
    }
    if let Some(year) = patch.tax_year {
        if !(2000..=2100).contains(&year) {
            return Err(DbError::Business("Nieprawidłowy rok podatkowy".into()));
        }
        set_setting(conn, TAX_YEAR_KEY, &year.to_string())?;
    }
    if let Some(method) = &patch.cost_method {
        if method != "incurred" && method != "on_sale" {
            return Err(DbError::Business("Sposób kosztów: incurred albo on_sale".into()));
        }
        set_setting(conn, COST_METHOD_KEY, method)?;
    }
    if let Some(cur) = &patch.base_currency {
        set_setting(conn, BASE_CURRENCY_KEY, cur.trim())?;
    }
    if let Some(platforms) = &patch.platforms {
        set_setting(conn, PLATFORMS_KEY, &platforms.join(","))?;
    }
    if let Some(alerts) = &patch.alert_thresholds {
        set_setting(
            conn,
            ALERTS_KEY,
            &alerts
                .iter()
                .map(|v| v.to_string())
                .collect::<Vec<_>>()
                .join(","),
        )?;
    }
    audit(conn, "config", 0, "update", Some(&serde_json::to_string(patch).unwrap_or_default()))?;
    get_config(conn)
}

pub fn get_backups_dir(conn: &Connection) -> Result<Option<String>, DbError> {
    Ok(get_setting(conn, BACKUPS_DIR_KEY)?.filter(|v| !v.trim().is_empty()))
}

pub fn set_backups_dir(conn: &Connection, path: Option<&str>) -> Result<(), DbError> {
    match path {
        Some(p) if !p.trim().is_empty() => set_setting(conn, BACKUPS_DIR_KEY, p.trim())?,
        _ => {
            conn.execute("DELETE FROM app_settings WHERE key = ?1", [BACKUPS_DIR_KEY])?;
        }
    }
    Ok(())
}

fn audit(
    conn: &Connection,
    entity_type: &str,
    entity_id: i64,
    action: &str,
    payload: Option<&str>,
) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO accounting_audit (entity_type, entity_id, action, payload)
         VALUES (?1, ?2, ?3, ?4)",
        params![entity_type, entity_id, action, payload],
    )?;
    Ok(())
}

fn platform_from_channel(channel: Option<&str>) -> String {
    let raw = channel.unwrap_or("").to_lowercase();
    if raw.contains("allegro") {
        "Allegro".into()
    } else if raw.contains("brick") || raw.is_empty() {
        "BrickLink".into()
    } else {
        "inne".into()
    }
}

pub fn backfill(conn: &Connection) -> Result<(), DbError> {
    let missing_sales: Vec<i64> = {
        let mut stmt = conn.prepare(
            "SELECT s.id FROM sales s
             LEFT JOIN accounting_sales a ON a.sale_id = s.id
             WHERE a.id IS NULL",
        )?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for sale_id in missing_sales {
        insert_sale_snapshot(conn, sale_id)?;
    }

    let missing_purchases: Vec<i64> = {
        let mut stmt = conn.prepare(
            "SELECT p.id FROM purchases p
             LEFT JOIN accounting_purchases a ON a.purchase_id = p.id
             LEFT JOIN accounting_purchase_dismissed d ON d.purchase_id = p.id
             WHERE a.id IS NULL AND d.purchase_id IS NULL",
        )?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for purchase_id in missing_purchases {
        insert_purchase_snapshot(conn, purchase_id)?;
    }
    Ok(())
}

pub fn on_sale_created(conn: &Connection, sale_id: i64) -> Result<(), DbError> {
    insert_sale_snapshot(conn, sale_id)?;
    audit(conn, "sale", sale_id, "create", None)
}

pub fn on_sale_updated(conn: &Connection, sale_id: i64) -> Result<(), DbError> {
    sync_sale_snapshot(conn, sale_id)?;
    audit(conn, "sale", sale_id, "update", None)
}

pub fn on_sale_undone(conn: &Connection, sale_id: i64) -> Result<(), DbError> {
    conn.execute(
        "UPDATE accounting_sales
         SET cancelled = 1, order_status = 'cancelled',
             payment_status = CASE WHEN payment_status = 'paid' THEN 'refunded' ELSE payment_status END,
             updated_at = datetime('now')
         WHERE sale_id = ?1",
        [sale_id],
    )?;
    audit(conn, "sale", sale_id, "undo", None)
}

pub fn on_purchase_created(conn: &Connection, purchase_id: i64) -> Result<(), DbError> {
    insert_purchase_snapshot(conn, purchase_id)?;
    audit(conn, "purchase", purchase_id, "create", None)
}

pub fn resync_purchase_snapshot(conn: &Connection, purchase_id: i64) -> Result<(), DbError> {
    conn.execute(
        "DELETE FROM accounting_purchases WHERE purchase_id = ?1",
        [purchase_id],
    )?;
    insert_purchase_snapshot(conn, purchase_id)
}

fn insert_sale_snapshot(conn: &Connection, sale_id: i64) -> Result<(), DbError> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM accounting_sales WHERE sale_id = ?1",
        [sale_id],
        |row| row.get(0),
    )?;
    if exists > 0 {
        return sync_sale_snapshot(conn, sale_id);
    }
    conn.execute(
        "INSERT INTO accounting_sales (
            sale_id, sale_date, sku, set_name, qty, unit_price_grosze, line_total_grosze,
            platform, shipping_charged_grosze, sale_kind, buyer_shipping_grosze
         )
         SELECT s.id, s.sale_date,
                (SELECT p.sku
                 FROM sale_items si
                 JOIN inventory_items i ON i.id = si.inventory_item_id
                 JOIN products p ON p.id = i.product_id
                 WHERE si.sale_id = s.id
                 ORDER BY si.id
                 LIMIT 1),
                (SELECT p.name
                 FROM sale_items si
                 JOIN inventory_items i ON i.id = si.inventory_item_id
                 JOIN products p ON p.id = i.product_id
                 WHERE si.sale_id = s.id
                 ORDER BY si.id
                 LIMIT 1),
                (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id),
                CASE
                  WHEN (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id) > 0
                  THEN CAST(ROUND(1.0 * (SELECT COALESCE(SUM(sale_price_grosze), 0) FROM sale_items WHERE sale_id = s.id)
                       / (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id)) AS INTEGER)
                  ELSE 0
                END,
                (SELECT COALESCE(SUM(sale_price_grosze), 0) FROM sale_items WHERE sale_id = s.id),
                ?2,
                COALESCE(s.shipping_charged_grosze, 0),
                COALESCE(s.sale_kind, 'UNREGISTERED_ACTIVITY'),
                COALESCE(s.shipping_charged_grosze, 0)
         FROM sales s
         WHERE s.id = ?1
           AND EXISTS (SELECT 1 FROM sale_items WHERE sale_id = s.id)",
        params![
            sale_id,
            platform_from_channel(
                conn.query_row("SELECT channel FROM sales WHERE id = ?1", [sale_id], |row| {
                    row.get::<_, Option<String>>(0)
                })
                .optional()?
                .flatten()
                .as_deref()
            )
        ],
    )?;
    Ok(())
}

fn sync_sale_snapshot(conn: &Connection, sale_id: i64) -> Result<(), DbError> {
    let price_sql = "(SELECT COALESCE(SUM(sale_price_grosze), 0) FROM sale_items WHERE sale_id = ?1)";
    let qty_sql = "(SELECT COUNT(*) FROM sale_items WHERE sale_id = ?1)";
    conn.execute(
        &format!(
            "UPDATE accounting_sales
             SET sale_date = (SELECT sale_date FROM sales WHERE id = ?1),
                 qty = {qty_sql},
                 unit_price_grosze = CASE WHEN {qty_sql} > 0 THEN CAST(ROUND(1.0 * {price_sql} / {qty_sql}) AS INTEGER) ELSE 0 END,
                 line_total_grosze = {price_sql},
                 shipping_charged_grosze = (SELECT COALESCE(shipping_charged_grosze, 0) FROM sales WHERE id = ?1),
                 buyer_shipping_grosze = (SELECT COALESCE(shipping_charged_grosze, 0) FROM sales WHERE id = ?1),
                 sale_kind = (SELECT COALESCE(sale_kind, 'UNREGISTERED_ACTIVITY') FROM sales WHERE id = ?1),
                 sku = (SELECT p.sku
                        FROM sale_items si
                        JOIN inventory_items i ON i.id = si.inventory_item_id
                        JOIN products p ON p.id = i.product_id
                        WHERE si.sale_id = ?1
                        ORDER BY si.id
                        LIMIT 1),
                 set_name = (SELECT p.name
                             FROM sale_items si
                             JOIN inventory_items i ON i.id = si.inventory_item_id
                             JOIN products p ON p.id = i.product_id
                             WHERE si.sale_id = ?1
                             ORDER BY si.id
                             LIMIT 1),
                 platform = CASE
                    WHEN platform IN ('BrickLink', 'Allegro', 'inne') THEN platform
                    ELSE platform
                 END,
                 updated_at = datetime('now')
             WHERE sale_id = ?1"
        ),
        [sale_id],
    )?;
    Ok(())
}

fn insert_purchase_snapshot(conn: &Connection, purchase_id: i64) -> Result<(), DbError> {
    let dismissed: i64 = conn.query_row(
        "SELECT COUNT(*) FROM accounting_purchase_dismissed WHERE purchase_id = ?1",
        [purchase_id],
        |row| row.get(0),
    )?;
    if dismissed > 0 {
        return Ok(());
    }
    // Import samej listy życzeń zapisuje zakup bez pozycji. Snapshot wymaga qty > 0.
    let item_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM purchase_items WHERE purchase_id = ?1",
        [purchase_id],
        |row| row.get(0),
    )?;
    if item_count == 0 {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO accounting_purchases (
            purchase_id, purchase_date, vendor, sku, set_name, qty,
            unit_cost_grosze, line_total_grosze, document_number, stock_status, notes
         )
         SELECT p.id, p.purchase_date, p.vendor,
                (SELECT pr.sku FROM purchase_items pi
                 JOIN products pr ON pr.id = pi.product_id
                 WHERE pi.purchase_id = p.id
                 ORDER BY pi.id
                 LIMIT 1),
                (SELECT pr.name FROM purchase_items pi
                 JOIN products pr ON pr.id = pi.product_id
                 WHERE pi.purchase_id = p.id
                 ORDER BY pi.id
                 LIMIT 1),
                (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id),
                CASE
                  WHEN (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) > 0
                  THEN CAST(ROUND(1.0 * (
                    (SELECT COALESCE(SUM(pi.unit_cost_grosze), 0) FROM purchase_items pi WHERE pi.purchase_id = p.id)
                    + p.extra_costs_grosze
                  ) / (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id)) AS INTEGER)
                  ELSE 0
                END,
                (SELECT COALESCE(SUM(pi.unit_cost_grosze), 0) FROM purchase_items pi WHERE pi.purchase_id = p.id)
                  + p.extra_costs_grosze,
                p.order_number,
                'IN_STOCK',
                p.notes
         FROM purchases p
         WHERE p.id = ?1",
        [purchase_id],
    )?;
    Ok(())
}

const DEFAULT_LIMIT_YEAR: i32 = 2026;
const DEFAULT_MIN_WAGE_GROSZE: i64 = 480_600;
const DEFAULT_MULTIPLIER_PCT: i64 = 225;
const DEFAULT_LIMIT_NOTES: &str = "225% minimalnego wynagrodzenia 4806 PLN";

pub(crate) fn seed_default_limit_if_empty(conn: &Connection) -> Result<(), DbError> {
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM activity_limits", [], |row| row.get(0))?;
    if n > 0 {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO activity_limits (year, min_wage_grosze, multiplier_pct, notes)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            DEFAULT_LIMIT_YEAR,
            DEFAULT_MIN_WAGE_GROSZE,
            DEFAULT_MULTIPLIER_PCT,
            DEFAULT_LIMIT_NOTES
        ],
    )?;
    Ok(())
}

fn limit_for_year(conn: &Connection, year: i32) -> Result<ActivityLimit, DbError> {
    seed_default_limit_if_empty(conn)?;
    let row = conn
        .query_row(
            "SELECT id, year, min_wage_grosze, multiplier_pct, notes
             FROM activity_limits WHERE year = ?1",
            [year],
            map_limit,
        )
        .optional()?;
    if let Some(limit) = row {
        return Ok(limit);
    }
    conn.query_row(
        "SELECT id, year, min_wage_grosze, multiplier_pct, notes
         FROM activity_limits ORDER BY year DESC LIMIT 1",
        [],
        map_limit,
    )
    .optional()?
    .ok_or_else(|| DbError::Business("Brak konfiguracji limitu DN".into()))
}

fn map_limit(row: &rusqlite::Row<'_>) -> rusqlite::Result<ActivityLimit> {
    let min_wage: i64 = row.get(2)?;
    let multiplier: i64 = row.get(3)?;
    let quarterly = quarterly_limit_grosze(min_wage, multiplier).unwrap_or(0);
    Ok(ActivityLimit {
        id: row.get(0)?,
        year: row.get(1)?,
        min_wage_grosze: min_wage,
        multiplier_pct: multiplier,
        quarterly_limit_grosze: quarterly,
        notes: row.get(4)?,
    })
}

pub fn list_limits(conn: &Connection) -> Result<Vec<ActivityLimit>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, year, min_wage_grosze, multiplier_pct, notes
         FROM activity_limits ORDER BY year DESC",
    )?;
    let rows = stmt.query_map([], map_limit)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn upsert_limit(conn: &Connection, input: &ActivityLimitInput) -> Result<ActivityLimit, DbError> {
    if input.year < 2000 || input.min_wage_grosze < 0 || input.multiplier_pct < 0 {
        return Err(DbError::Business("Nieprawidłowy limit".into()));
    }
    conn.execute(
        "INSERT INTO activity_limits (year, min_wage_grosze, multiplier_pct, notes)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(year) DO UPDATE SET
            min_wage_grosze = excluded.min_wage_grosze,
            multiplier_pct = excluded.multiplier_pct,
            notes = excluded.notes",
        params![
            input.year,
            input.min_wage_grosze,
            input.multiplier_pct,
            input.notes
        ],
    )?;
    audit(conn, "limit", i64::from(input.year), "upsert", None)?;
    limit_for_year(conn, input.year)
}

fn quarter_bounds(year: i32, quarter: u8) -> (String, String) {
    match quarter {
        1 => (format!("{year}-01-01"), format!("{year}-03-31")),
        2 => (format!("{year}-04-01"), format!("{year}-06-30")),
        3 => (format!("{year}-07-01"), format!("{year}-09-30")),
        _ => (format!("{year}-10-01"), format!("{year}-12-31")),
    }
}

fn sum_due(conn: &Connection, from: &str, to: &str) -> Result<i64, DbError> {
    let sales: i64 = conn.query_row(
        "SELECT COALESCE(SUM(
            CASE WHEN cancelled = 1 OR sale_kind = 'PRIVATE_ASSET' THEN 0
            ELSE line_total_grosze + buyer_shipping_grosze - discount_grosze - refund_grosze END
         ), 0)
         FROM accounting_sales
         WHERE sale_date >= ?1 AND sale_date <= ?2",
        params![from, to],
        |row| row.get(0),
    )?;
    let other: i64 = conn.query_row(
        "SELECT COALESCE(SUM(amount_grosze), 0)
         FROM activity_other_income
         WHERE income_date >= ?1 AND income_date <= ?2",
        params![from, to],
        |row| row.get(0),
    )?;
    sales.checked_add(other).ok_or(DbError::Business("Przepełnienie przychodu".into()))
}

fn sum_tax_revenue(conn: &Connection, from: &str, to: &str) -> Result<i64, DbError> {
    let dn: i64 = conn.query_row(
        "SELECT COALESCE(SUM(
            CASE
              WHEN cancelled = 1 OR sale_kind = 'PRIVATE_ASSET' THEN 0
              WHEN payment_status = 'unpaid' THEN 0
              ELSE MAX(cash_received_grosze, 0) - refund_grosze
            END
         ), 0)
         FROM accounting_sales
         WHERE COALESCE(payment_date, sale_date) >= ?1
           AND COALESCE(payment_date, sale_date) <= ?2",
        params![from, to],
        |row| row.get(0),
    )?;
    let private: i64 = conn.query_row(
        "SELECT COALESCE(SUM(
            CASE WHEN a.cancelled = 1 THEN 0
            ELSE a.line_total_grosze + a.buyer_shipping_grosze - a.discount_grosze - a.refund_grosze END
         ), 0)
         FROM accounting_sales a
         WHERE a.sale_kind = 'PRIVATE_ASSET'
           AND a.sale_date >= ?1 AND a.sale_date <= ?2
           AND EXISTS (
             SELECT 1 FROM sale_items si
             JOIN inventory_items i ON i.id = si.inventory_item_id
             WHERE si.sale_id = a.sale_id
               AND i.purchase_date IS NOT NULL
               AND a.sale_date <= date(i.purchase_date, 'start of month', '+7 months', '-1 day')
           )",
        params![from, to],
        |row| row.get(0),
    )?;
    dn.checked_add(private).ok_or(DbError::Business("Przepełnienie przychodu".into()))
}

fn sum_cash(conn: &Connection, from: &str, to: &str) -> Result<i64, DbError> {
    Ok(conn.query_row(
        "SELECT COALESCE(SUM(cash_received_grosze), 0)
         FROM accounting_sales
         WHERE COALESCE(payment_date, sale_date) >= ?1
           AND COALESCE(payment_date, sale_date) <= ?2",
        params![from, to],
        |row| row.get(0),
    )?)
}

fn pln_cost_sql() -> &'static str {
    "CASE WHEN currency = 'PLN' OR currency IS NULL THEN amount_grosze
          ELSE amount_grosze * COALESCE(fx_rate_bps, 0) / 10000 END"
}

fn operating_costs(conn: &Connection, from: &str, to: &str) -> Result<i64, DbError> {
    let sql = format!(
        "SELECT COALESCE(SUM({}), 0) FROM accounting_costs
         WHERE incurred_date >= ?1 AND incurred_date <= ?2
           AND category != 'lego_sets'",
        pln_cost_sql()
    );
    Ok(conn.query_row(&sql, params![from, to], |row| row.get(0))?)
}

fn tax_costs(conn: &Connection, from: &str, to: &str, method: &str) -> Result<i64, DbError> {
    let ops_sql = format!(
        "SELECT COALESCE(SUM({}), 0) FROM accounting_costs
         WHERE COALESCE(paid_date, incurred_date) >= ?1 AND COALESCE(paid_date, incurred_date) <= ?2
           AND tax_deductible = 1
           AND category != 'lego_sets'",
        pln_cost_sql()
    );
    let ops: i64 = conn.query_row(&ops_sql, params![from, to], |row| row.get(0))?;
    let goods: i64 = if method == "incurred" {
        conn.query_row(
            "SELECT COALESCE(SUM(line_total_grosze), 0)
             FROM accounting_purchases
             WHERE tax_deductible = 1
               AND COALESCE(payment_date, purchase_date) >= ?1
               AND COALESCE(payment_date, purchase_date) <= ?2",
            params![from, to],
            |row| row.get(0),
        )?
    } else {
        conn.query_row(
            "SELECT COALESCE(SUM(i.purchase_price_grosze), 0)
             FROM accounting_sales a
             JOIN sales s ON s.id = a.sale_id
             JOIN sale_items si ON si.sale_id = s.id
             JOIN inventory_items i ON i.id = si.inventory_item_id
             WHERE a.cancelled = 0
               AND a.sale_kind != 'PRIVATE_ASSET'
               AND a.sale_date >= ?1 AND a.sale_date <= ?2",
            params![from, to],
            |row| row.get(0),
        )?
    };
    goods.checked_add(ops).ok_or(DbError::Business("Przepełnienie kosztów".into()))
}

pub fn dashboard(conn: &Connection, from: &str, to: &str) -> Result<AccountingDashboard, DbError> {
    backfill(conn)?;
    validate_iso_date(from)?;
    validate_iso_date(to)?;
    let year = iso_year(to).unwrap_or(2026);
    let quarter = quarter_of_iso_date(to).unwrap_or(1);
    let (q_from, q_to) = quarter_bounds(year, quarter);
    let limit = limit_for_year(conn, year)?;
    let cfg = get_config(conn)?;
    let due_revenue_grosze = sum_due(conn, from, to)?;
    let due_revenue_quarter_grosze = sum_due(conn, &q_from, &q_to)?;
    let tax_revenue_grosze = sum_tax_revenue(conn, from, to)?;
    let cash_received_grosze = sum_cash(conn, from, to)?;
    let tax_costs_grosze = tax_costs(conn, from, to, &cfg.cost_method)?;
    let operating_costs_grosze = operating_costs(conn, from, to)?;
    let tax_income = tax_income_grosze(tax_revenue_grosze, tax_costs_grosze)
        .map_err(|_| DbError::Business("Przepełnienie dochodu".into()))?;
    let warehouse_value_grosze: i64 = conn.query_row(
        "SELECT COALESCE(SUM(purchase_price_grosze), 0)
         FROM inventory_items WHERE status IN ('IN_STOCK', 'RESERVED')",
        [],
        |row| row.get(0),
    )?;
    let order_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM accounting_sales
         WHERE sale_date >= ?1 AND sale_date <= ?2 AND cancelled = 0",
        params![from, to],
        |row| row.get(0),
    )?;
    let sets_sold: i64 = conn.query_row(
        "SELECT COALESCE(SUM(qty), 0) FROM accounting_sales
         WHERE sale_date >= ?1 AND sale_date <= ?2 AND cancelled = 0",
        params![from, to],
        |row| row.get(0),
    )?;
    let warehouse_profit_grosze: i64 = conn.query_row(
        "SELECT COALESCE(SUM(si.result_grosze), 0)
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         WHERE s.reversed_at IS NULL
           AND s.sale_date >= ?1 AND s.sale_date <= ?2",
        params![from, to],
        |row| row.get(0),
    )?;
    let year_from = format!("{year}-01-01");
    let year_to = format!("{year}-12-31");
    let year_due_grosze = sum_due(conn, &year_from, &year_to)?;
    let year_tax_costs_grosze = tax_costs(conn, &year_from, &year_to, &cfg.cost_method)?;
    let usage_pct = limit_usage_pct(due_revenue_quarter_grosze, limit.quarterly_limit_grosze);
    let remaining = limit.quarterly_limit_grosze.saturating_sub(due_revenue_quarter_grosze);
    Ok(AccountingDashboard {
        from_date: from.into(),
        to_date: to.into(),
        due_revenue_grosze,
        due_revenue_quarter_grosze,
        tax_revenue_grosze,
        cash_received_grosze,
        tax_costs_grosze,
        operating_costs_grosze,
        tax_income_grosze: tax_income,
        warehouse_value_grosze,
        warehouse_profit_grosze,
        order_count,
        sets_sold,
        year_due_grosze,
        year_tax_costs_grosze,
        remaining_grosze: remaining,
        usage_pct,
        alert_level: limit_alert_level(usage_pct),
        ceidg_required: usage_pct >= 100,
        quarter,
        limit_year: limit.year,
        limit,
    })
}

fn validate_iso_date(value: &str) -> Result<(), DbError> {
    if value.len() != 10 || iso_year(value).is_none() || quarter_of_iso_date(value).is_none() {
        return Err(DbError::Business(format!("Nieprawidłowa data: {value}")));
    }
    Ok(())
}

fn map_sale(row: &rusqlite::Row<'_>) -> rusqlite::Result<AccountingSaleRow> {
    let unit: i64 = row.get(10)?;
    let line: i64 = row.get(11)?;
    let shipping: i64 = row.get(12)?;
    let discount: i64 = row.get(17)?;
    let cancelled: i64 = row.get(18)?;
    let cancelled_bool = cancelled != 0;
    Ok(AccountingSaleRow {
        id: row.get(0)?,
        sale_id: row.get(1)?,
        sale_date: row.get(2)?,
        payment_date: row.get(3)?,
        platform: row.get(4)?,
        order_number: row.get(5)?,
        buyer: row.get(6)?,
        sku: row.get(7)?,
        set_name: row.get(8)?,
        qty: row.get(9)?,
        unit_price_grosze: unit,
        line_total_grosze: line,
        shipping_charged_grosze: shipping,
        payment_status: row.get(13)?,
        order_status: row.get(14)?,
        fulfilled_date: row.get(15)?,
        cash_received_grosze: row.get(16)?,
        discount_grosze: discount,
        cancelled: cancelled_bool,
        due_revenue_grosze: if cancelled_bool
            || row.get::<_, Option<String>>(19)?.as_deref() == Some("PRIVATE_ASSET")
        {
            0
        } else {
            due_revenue_grosze(line, row.get::<_, i64>(21).unwrap_or(0), discount, cancelled_bool)
                .unwrap_or(0)
                .saturating_sub(row.get::<_, i64>(20).unwrap_or(0))
        },
        tax_revenue_grosze: {
            let kind = row.get::<_, Option<String>>(19)?;
            let status: String = row.get(13)?;
            if cancelled_bool || kind.as_deref() == Some("PRIVATE_ASSET") || status == "unpaid" {
                0
            } else {
                row.get::<_, i64>(16)?
                    .saturating_sub(row.get::<_, i64>(20).unwrap_or(0))
                    .max(0)
            }
        },
        sale_kind: row.get::<_, Option<String>>(19)?.unwrap_or_else(|| "UNREGISTERED_ACTIVITY".into()),
        refund_grosze: row.get::<_, i64>(20).unwrap_or(0),
        buyer_shipping_grosze: row.get::<_, i64>(21).unwrap_or(0),
        lines: Vec::new(),
    })
}

fn sale_lines(conn: &Connection, sale_id: i64) -> Result<Vec<AccountingDocLine>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT p.sku, p.name, COUNT(*)
         FROM sale_items si
         JOIN inventory_items i ON i.id = si.inventory_item_id
         JOIN products p ON p.id = i.product_id
         WHERE si.sale_id = ?1
         GROUP BY p.sku, p.name
         ORDER BY MIN(si.id)",
    )?;
    let rows = stmt.query_map([sale_id], |row| {
        Ok(AccountingDocLine {
            sku: row.get(0)?,
            name: row.get(1)?,
            qty: row.get(2)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
}

fn purchase_lines(conn: &Connection, purchase_id: i64) -> Result<Vec<AccountingDocLine>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT COALESCE(NULLIF(pi.product_sku, ''), p.sku),
                COALESCE(NULLIF(pi.product_name, ''), p.name),
                COUNT(*)
         FROM purchase_items pi
         JOIN products p ON p.id = pi.product_id
         WHERE pi.purchase_id = ?1
         GROUP BY 1, 2
         ORDER BY MIN(pi.id)",
    )?;
    let rows = stmt.query_map([purchase_id], |row| {
        Ok(AccountingDocLine {
            sku: row.get(0)?,
            name: row.get(1)?,
            qty: row.get(2)?,
        })
    })?;
    rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
}

fn fill_sale_lines(conn: &Connection, row: &mut AccountingSaleRow) -> Result<(), DbError> {
    if let Some(sale_id) = row.sale_id {
        row.lines = sale_lines(conn, sale_id)?;
    }
    Ok(())
}

fn fill_purchase_lines(conn: &Connection, row: &mut AccountingPurchaseRow) -> Result<(), DbError> {
    if let Some(purchase_id) = row.purchase_id {
        row.lines = purchase_lines(conn, purchase_id)?;
    }
    Ok(())
}

const SALE_SELECT: &str = "SELECT id, sale_id, sale_date, payment_date, platform, order_number, buyer,
        sku, set_name, qty, unit_price_grosze, line_total_grosze, shipping_charged_grosze,
        payment_status, order_status, fulfilled_date, cash_received_grosze,
        discount_grosze, cancelled, sale_kind, refund_grosze, buyer_shipping_grosze
 FROM accounting_sales";

pub fn list_sales(
    conn: &Connection,
    from: Option<&str>,
    to: Option<&str>,
    query: Option<&str>,
    limit: i64,
    offset: i64,
) -> Result<Vec<AccountingSaleRow>, DbError> {
    backfill(conn)?;
    let mut sql = SALE_SELECT.to_string();
    sql.push_str(" WHERE 1=1");
    if from.is_some() {
        sql.push_str(" AND sale_date >= ?");
    }
    if to.is_some() {
        sql.push_str(" AND sale_date <= ?");
    }
    if query.is_some() {
        sql.push_str(
            " AND (sku LIKE ? OR set_name LIKE ? OR IFNULL(order_number,'') LIKE ? OR IFNULL(buyer,'') LIKE ?
              OR EXISTS (
                SELECT 1 FROM sale_items si
                JOIN inventory_items i ON i.id = si.inventory_item_id
                JOIN products p ON p.id = i.product_id
                WHERE si.sale_id = accounting_sales.sale_id AND (p.sku LIKE ? OR p.name LIKE ?)
              ))",
        );
    }
    sql.push_str(" ORDER BY sale_date DESC, id DESC LIMIT ? OFFSET ?");

    let mut stmt = conn.prepare(&sql)?;
    let mut idx = 1;
    if from.is_some() {
        idx += 1;
    }
    if to.is_some() {
        idx += 1;
    }
    if query.is_some() {
        idx += 6;
    }
    let _ = idx;

    let like = query.map(|q| format!("%{q}%"));
    let mut rows = Vec::new();
    match (from, to, like.as_deref()) {
        (Some(f), Some(t), Some(q)) => {
            for row in stmt.query_map(params![f, t, q, q, q, q, q, q, limit, offset], map_sale)? {
                rows.push(row?);
            }
        }
        (Some(f), Some(t), None) => {
            for row in stmt.query_map(params![f, t, limit, offset], map_sale)? {
                rows.push(row?);
            }
        }
        (None, None, Some(q)) => {
            for row in stmt.query_map(params![q, q, q, q, q, q, limit, offset], map_sale)? {
                rows.push(row?);
            }
        }
        _ => {
            for row in stmt.query_map(params![limit, offset], map_sale)? {
                rows.push(row?);
            }
        }
    }
    for row in &mut rows {
        fill_sale_lines(conn, row)?;
    }
    Ok(rows)
}

pub fn update_sale(
    conn: &Connection,
    id: i64,
    patch: &AccountingSalePatch,
) -> Result<AccountingSaleRow, DbError> {
    let mut current = conn
        .query_row(&format!("{SALE_SELECT} WHERE id = ?1"), [id], map_sale)
        .optional()?
        .ok_or_else(|| DbError::Business("Nie znaleziono ewidencji sprzedaży".into()))?;

    if let Some(v) = &patch.payment_date {
        if !v.is_empty() {
            validate_iso_date(v)?;
        }
        current.payment_date = if v.is_empty() { None } else { Some(v.clone()) };
    }
    if let Some(v) = &patch.platform {
        current.platform = v.clone();
    }
    if let Some(v) = &patch.order_number {
        current.order_number = empty_opt(v);
    }
    if let Some(v) = &patch.buyer {
        current.buyer = empty_opt(v);
    }
    if let Some(v) = patch.shipping_charged_grosze {
        if v < 0 {
            return Err(DbError::Business("Kwota nie może być ujemna".into()));
        }
        current.shipping_charged_grosze = v;
    }
    if let Some(v) = &patch.payment_status {
        current.payment_status = v.clone();
    }
    if let Some(v) = &patch.order_status {
        current.order_status = v.clone();
        if v == "cancelled" || v == "returned" {
            current.cancelled = true;
        }
    }
    if let Some(v) = &patch.fulfilled_date {
        if !v.is_empty() {
            validate_iso_date(v)?;
        }
        current.fulfilled_date = if v.is_empty() { None } else { Some(v.clone()) };
    }
    if let Some(v) = patch.cash_received_grosze {
        if v < 0 {
            return Err(DbError::Business("Kwota nie może być ujemna".into()));
        }
        current.cash_received_grosze = v;
    }
    if let Some(v) = patch.discount_grosze {
        if v < 0 {
            return Err(DbError::Business("Kwota nie może być ujemna".into()));
        }
        current.discount_grosze = v;
    }
    if let Some(v) = patch.cancelled {
        current.cancelled = v;
        if v && current.order_status == "open" {
            current.order_status = "cancelled".into();
        }
    }
    if let Some(v) = &patch.sale_kind {
        current.sale_kind = if v == "PRIVATE_ASSET" {
            "PRIVATE_ASSET".into()
        } else {
            "UNREGISTERED_ACTIVITY".into()
        };
    }
    if let Some(v) = patch.refund_grosze {
        if v < 0 {
            return Err(DbError::Business("Kwota nie może być ujemna".into()));
        }
        current.refund_grosze = v;
    }
    if let Some(v) = patch.buyer_shipping_grosze {
        if v < 0 {
            return Err(DbError::Business("Kwota nie może być ujemna".into()));
        }
        current.buyer_shipping_grosze = v;
        current.shipping_charged_grosze = v;
    }

    conn.execute(
        "UPDATE accounting_sales SET
            payment_date = ?1, platform = ?2, order_number = ?3, buyer = ?4,
            shipping_charged_grosze = ?5, payment_status = ?6, order_status = ?7,
            fulfilled_date = ?8, cash_received_grosze = ?9, discount_grosze = ?10,
            cancelled = ?11, sale_kind = ?12, refund_grosze = ?13,
            buyer_shipping_grosze = ?14, updated_at = datetime('now')
         WHERE id = ?15",
        params![
            current.payment_date,
            current.platform,
            current.order_number,
            current.buyer,
            current.shipping_charged_grosze,
            current.payment_status,
            current.order_status,
            current.fulfilled_date,
            current.cash_received_grosze,
            current.discount_grosze,
            if current.cancelled { 1 } else { 0 },
            current.sale_kind,
            current.refund_grosze,
            current.buyer_shipping_grosze,
            id
        ],
    )?;
    if let Some(sale_id) = current.sale_id {
        conn.execute(
            "UPDATE sales SET sale_kind = ?1, shipping_charged_grosze = ?2 WHERE id = ?3",
            params![current.sale_kind, current.buyer_shipping_grosze, sale_id],
        )?;
    }
    audit(
        conn,
        "sale",
        id,
        "patch",
        Some(&serde_json::to_string(patch).unwrap_or_default()),
    )?;
    let mut row = conn
        .query_row(&format!("{SALE_SELECT} WHERE id = ?1"), [id], map_sale)
        .map_err(DbError::from)?;
    fill_sale_lines(conn, &mut row)?;
    Ok(row)
}

fn get_grosze(row: &rusqlite::Row<'_>, idx: usize) -> rusqlite::Result<i64> {
    use rusqlite::types::ValueRef;
    match row.get_ref(idx)? {
        ValueRef::Integer(value) => Ok(value),
        ValueRef::Real(value) => Ok(value.round() as i64),
        ValueRef::Null => Ok(0),
        other => Err(rusqlite::Error::InvalidColumnType(
            idx,
            match idx {
                8 => "unit_cost_grosze",
                9 => "line_total_grosze",
                _ => "grosze",
            }
            .to_string(),
            other.data_type(),
        )),
    }
}

fn empty_opt(value: &str) -> Option<String> {
    let t = value.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.into())
    }
}

fn map_purchase(row: &rusqlite::Row<'_>) -> rusqlite::Result<AccountingPurchaseRow> {
    Ok(AccountingPurchaseRow {
        id: row.get(0)?,
        purchase_id: row.get(1)?,
        purchase_date: row.get(2)?,
        vendor: row.get(3)?,
        sku: row.get(4)?,
        set_name: row.get(5)?,
        ean: row.get(6)?,
        qty: row.get(7)?,
        unit_cost_grosze: get_grosze(row, 8)?,
        line_total_grosze: get_grosze(row, 9)?,
        document_number: row.get(10)?,
        document_type: row.get(11)?,
        payment_date: row.get(12)?,
        tax_deductible: row.get::<_, i64>(13)? != 0,
        stock_status: row.get(14)?,
        notes: row.get(15)?,
        lines: Vec::new(),
    })
}

const PURCHASE_SELECT: &str = "SELECT id, purchase_id, purchase_date, vendor, sku, set_name, ean, qty,
        unit_cost_grosze, line_total_grosze, document_number, document_type,
        payment_date, tax_deductible, stock_status, notes
 FROM accounting_purchases";

pub fn list_purchases(
    conn: &Connection,
    from: Option<&str>,
    to: Option<&str>,
    query: Option<&str>,
    limit: i64,
) -> Result<Vec<AccountingPurchaseRow>, DbError> {
    backfill(conn)?;
    let mut sql = PURCHASE_SELECT.to_string();
    sql.push_str(" WHERE 1=1");
    if from.is_some() {
        sql.push_str(" AND purchase_date >= ?");
    }
    if to.is_some() {
        sql.push_str(" AND purchase_date <= ?");
    }
    if query.is_some() {
        sql.push_str(
            " AND (IFNULL(sku,'') LIKE ? OR IFNULL(set_name,'') LIKE ? OR IFNULL(vendor,'') LIKE ?
              OR EXISTS (
                SELECT 1 FROM purchase_items pi
                JOIN products p ON p.id = pi.product_id
                WHERE pi.purchase_id = accounting_purchases.purchase_id
                  AND (COALESCE(NULLIF(pi.product_sku, ''), p.sku) LIKE ?
                    OR COALESCE(NULLIF(pi.product_name, ''), p.name) LIKE ?)
              ))",
        );
    }
    sql.push_str(" ORDER BY purchase_date DESC, id DESC LIMIT ?");
    let mut stmt = conn.prepare(&sql)?;
    let like = query.map(|q| format!("%{q}%"));
    let mut rows = Vec::new();
    match (from, to, like.as_deref()) {
        (Some(f), Some(t), Some(q)) => {
            for row in stmt.query_map(params![f, t, q, q, q, q, q, limit], map_purchase)? {
                rows.push(row?);
            }
        }
        (Some(f), Some(t), None) => {
            for row in stmt.query_map(params![f, t, limit], map_purchase)? {
                rows.push(row?);
            }
        }
        (None, None, Some(q)) => {
            for row in stmt.query_map(params![q, q, q, q, q, limit], map_purchase)? {
                rows.push(row?);
            }
        }
        _ => {
            for row in stmt.query_map(params![limit], map_purchase)? {
                rows.push(row?);
            }
        }
    }
    for row in &mut rows {
        fill_purchase_lines(conn, row)?;
    }
    Ok(rows)
}

pub fn update_purchase(
    conn: &Connection,
    id: i64,
    patch: &AccountingPurchasePatch,
) -> Result<AccountingPurchaseRow, DbError> {
    let mut current = conn
        .query_row(&format!("{PURCHASE_SELECT} WHERE id = ?1"), [id], map_purchase)
        .optional()?
        .ok_or_else(|| DbError::Business("Nie znaleziono ewidencji zakupu".into()))?;
    if let Some(v) = &patch.ean {
        current.ean = empty_opt(v);
    }
    if let Some(v) = &patch.document_number {
        current.document_number = empty_opt(v);
    }
    if let Some(v) = &patch.document_type {
        current.document_type = v.clone();
    }
    if let Some(v) = &patch.payment_date {
        if !v.is_empty() {
            validate_iso_date(v)?;
        }
        current.payment_date = if v.is_empty() { None } else { Some(v.clone()) };
    }
    if let Some(v) = patch.tax_deductible {
        current.tax_deductible = v;
    }
    if let Some(v) = &patch.notes {
        current.notes = empty_opt(v);
    }
    conn.execute(
        "UPDATE accounting_purchases SET
            ean = ?1, document_number = ?2, document_type = ?3, payment_date = ?4,
            tax_deductible = ?5, notes = ?6, updated_at = datetime('now')
         WHERE id = ?7",
        params![
            current.ean,
            current.document_number,
            current.document_type,
            current.payment_date,
            if current.tax_deductible { 1 } else { 0 },
            current.notes,
            id
        ],
    )?;
    audit(
        conn,
        "purchase",
        id,
        "patch",
        Some(&serde_json::to_string(patch).unwrap_or_default()),
    )?;
    let mut row = conn
        .query_row(&format!("{PURCHASE_SELECT} WHERE id = ?1"), [id], map_purchase)
        .map_err(DbError::from)?;
    fill_purchase_lines(conn, &mut row)?;
    Ok(row)
}

pub fn delete_purchase(conn: &Connection, id: i64) -> Result<(), DbError> {
    let purchase_id = conn
        .query_row(
            "SELECT purchase_id FROM accounting_purchases WHERE id = ?1",
            [id],
            |row| row.get::<_, Option<i64>>(0),
        )
        .optional()?
        .ok_or_else(|| DbError::Business("Nie znaleziono ewidencji zakupu".into()))?;
    if let Some(purchase_id) = purchase_id {
        conn.execute(
            "INSERT OR IGNORE INTO accounting_purchase_dismissed (purchase_id) VALUES (?1)",
            [purchase_id],
        )?;
    }
    let n = conn.execute("DELETE FROM accounting_purchases WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(DbError::Business("Nie znaleziono ewidencji zakupu".into()));
    }
    audit(conn, "purchase", id, "delete", None)
}

pub fn delete_purchases(conn: &Connection, ids: &[i64]) -> Result<i64, DbError> {
    if ids.is_empty() {
        return Ok(0);
    }
    let tx = conn.unchecked_transaction()?;
    for id in ids {
        delete_purchase(&tx, *id)?;
    }
    tx.commit()?;
    Ok(ids.len() as i64)
}

pub fn delete_purchases_filtered(
    conn: &Connection,
    from: Option<&str>,
    to: Option<&str>,
    query: Option<&str>,
) -> Result<i64, DbError> {
    let mut sql = "SELECT id FROM accounting_purchases WHERE 1=1".to_string();
    if from.is_some() {
        sql.push_str(" AND purchase_date >= ?");
    }
    if to.is_some() {
        sql.push_str(" AND purchase_date <= ?");
    }
    if query.is_some() {
        sql.push_str(
            " AND (IFNULL(sku,'') LIKE ? OR IFNULL(set_name,'') LIKE ? OR IFNULL(vendor,'') LIKE ?)",
        );
    }
    let like = query.map(|q| format!("%{q}%"));
    let ids = {
        let mut stmt = conn.prepare(&sql)?;
        let mut rows = match (from, to, like.as_deref()) {
            (Some(f), Some(t), Some(q)) => stmt.query(params![f, t, q, q, q])?,
            (Some(f), Some(t), None) => stmt.query(params![f, t])?,
            (None, None, Some(q)) => stmt.query(params![q, q, q])?,
            _ => stmt.query([])?,
        };
        let mut ids = Vec::new();
        while let Some(row) = rows.next()? {
            ids.push(row.get(0)?);
        }
        ids
    };
    delete_purchases(conn, &ids)
}

fn amount_pln(amount: i64, currency: &str, fx_rate_bps: Option<i64>) -> Result<i64, DbError> {
    if currency.eq_ignore_ascii_case("PLN") {
        return Ok(amount);
    }
    let rate = fx_rate_bps.ok_or_else(|| {
        DbError::Business("Kurs przeliczeniowy wymagany dla waluty obcej".into())
    })?;
    amount
        .checked_mul(rate)
        .and_then(|v| v.checked_div(10_000))
        .ok_or_else(|| DbError::Business("Przepełnienie przeliczenia waluty".into()))
}

fn map_cost(row: &rusqlite::Row<'_>) -> rusqlite::Result<AccountingCostRow> {
    let amount: i64 = row.get(3)?;
    let currency: String = row.get(4)?;
    let fx: Option<i64> = row.get(5)?;
    let pln = if currency.eq_ignore_ascii_case("PLN") {
        amount
    } else {
        amount.saturating_mul(fx.unwrap_or(0)).saturating_div(10_000)
    };
    Ok(AccountingCostRow {
        id: row.get(0)?,
        incurred_date: row.get(1)?,
        category: row.get(2)?,
        amount_grosze: amount,
        currency,
        fx_rate_bps: fx,
        amount_pln_grosze: pln,
        vendor: row.get(6)?,
        document_number: row.get(7)?,
        description: row.get(8)?,
        sale_id: row.get(9)?,
        settlement_status: row.get(10)?,
        tax_deductible: row.get::<_, i64>(11)? != 0,
        paid_date: row.get(12)?,
    })
}

const COST_SELECT: &str = "SELECT id, incurred_date, category, amount_grosze, currency, fx_rate_bps,
        vendor, document_number, description, sale_id, settlement_status, tax_deductible, paid_date
 FROM accounting_costs";

pub fn list_costs(
    conn: &Connection,
    from: Option<&str>,
    to: Option<&str>,
    limit: i64,
) -> Result<Vec<AccountingCostRow>, DbError> {
    let mut sql = COST_SELECT.to_string();
    sql.push_str(" WHERE 1=1");
    if from.is_some() {
        sql.push_str(" AND incurred_date >= ?");
    }
    if to.is_some() {
        sql.push_str(" AND incurred_date <= ?");
    }
    sql.push_str(" ORDER BY incurred_date DESC, id DESC LIMIT ?");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = Vec::new();
    match (from, to) {
        (Some(f), Some(t)) => {
            for row in stmt.query_map(params![f, t, limit], map_cost)? {
                rows.push(row?);
            }
        }
        _ => {
            for row in stmt.query_map(params![limit], map_cost)? {
                rows.push(row?);
            }
        }
    }
    Ok(rows)
}

fn validate_cost_input(input: &AccountingCostInput) -> Result<(String, String), DbError> {
    validate_iso_date(&input.incurred_date)?;
    if let Some(paid) = input.paid_date.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        validate_iso_date(paid)?;
    }
    if input.amount_grosze < 0 {
        return Err(DbError::Business("Kwota nie może być ujemna".into()));
    }
    let category = input.category.trim().to_string();
    if !COST_CATEGORIES.contains(&category.as_str()) {
        return Err(DbError::Business("Nieznana kategoria kosztu".into()));
    }
    let currency = input
        .currency
        .as_deref()
        .unwrap_or("PLN")
        .trim()
        .to_uppercase();
    if currency != "PLN" && input.fx_rate_bps.is_none() {
        return Err(DbError::Business("Kurs przeliczeniowy wymagany".into()));
    }
    let _ = amount_pln(input.amount_grosze, &currency, input.fx_rate_bps)?;
    Ok((category, currency))
}

pub fn create_cost(conn: &Connection, input: &AccountingCostInput) -> Result<AccountingCostRow, DbError> {
    let (category, currency) = validate_cost_input(input)?;
    let status = input
        .settlement_status
        .as_deref()
        .filter(|v| *v == "open" || *v == "settled")
        .unwrap_or("open");
    conn.execute(
        "INSERT INTO accounting_costs (
            incurred_date, category, amount_grosze, currency, fx_rate_bps,
            vendor, document_number, description, sale_id, settlement_status, tax_deductible, paid_date
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            input.incurred_date,
            category,
            input.amount_grosze,
            currency,
            input.fx_rate_bps,
            empty_opt(input.vendor.as_deref().unwrap_or("")),
            empty_opt(input.document_number.as_deref().unwrap_or("")),
            empty_opt(input.description.as_deref().unwrap_or("")),
            input.sale_id,
            status,
            if input.tax_deductible.unwrap_or(true) { 1 } else { 0 },
            empty_opt(input.paid_date.as_deref().unwrap_or("")),
        ],
    )?;
    let id = conn.last_insert_rowid();
    audit(conn, "cost", id, "create", None)?;
    conn.query_row(&format!("{COST_SELECT} WHERE id = ?1"), [id], map_cost)
        .map_err(DbError::from)
}

pub fn update_cost(
    conn: &Connection,
    id: i64,
    input: &AccountingCostInput,
) -> Result<AccountingCostRow, DbError> {
    let (category, currency) = validate_cost_input(input)?;
    let status = input
        .settlement_status
        .as_deref()
        .filter(|v| *v == "open" || *v == "settled")
        .unwrap_or("open");
    let n = conn.execute(
        "UPDATE accounting_costs SET
            incurred_date = ?1, category = ?2, amount_grosze = ?3, currency = ?4,
            fx_rate_bps = ?5, vendor = ?6, document_number = ?7, description = ?8,
            sale_id = ?9, settlement_status = ?10, tax_deductible = ?11, paid_date = ?12
         WHERE id = ?13",
        params![
            input.incurred_date,
            category,
            input.amount_grosze,
            currency,
            input.fx_rate_bps,
            empty_opt(input.vendor.as_deref().unwrap_or("")),
            empty_opt(input.document_number.as_deref().unwrap_or("")),
            empty_opt(input.description.as_deref().unwrap_or("")),
            input.sale_id,
            status,
            if input.tax_deductible.unwrap_or(true) { 1 } else { 0 },
            empty_opt(input.paid_date.as_deref().unwrap_or("")),
            id
        ],
    )?;
    if n == 0 {
        return Err(DbError::Business("Nie znaleziono kosztu".into()));
    }
    audit(conn, "cost", id, "update", None)?;
    conn.query_row(&format!("{COST_SELECT} WHERE id = ?1"), [id], map_cost)
        .map_err(DbError::from)
}

pub fn delete_cost(conn: &Connection, id: i64) -> Result<(), DbError> {
    let n = conn.execute("DELETE FROM accounting_costs WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(DbError::Business("Nie znaleziono kosztu".into()));
    }
    audit(conn, "cost", id, "delete", None)
}

fn condition_sql(alias: &str) -> String {
    format!(
        "AND (?5 IS NULL OR (
            (?5 = 'New' AND (
                instr(lower(IFNULL({alias}.condition_label,'')), 'new') > 0
                OR instr(lower(IFNULL({alias}.condition_label,'')), 'sealed') > 0
                OR instr(IFNULL({alias}.condition_label,''), 'Nowy') > 0
            ))
            OR (?5 = 'Used' AND (
                instr(lower(IFNULL({alias}.condition_label,'')), 'used') > 0
                OR instr(lower(IFNULL({alias}.condition_label,'')), 'complete') > 0
                OR instr(lower(IFNULL({alias}.condition_label,'')), 'incomplete') > 0
                OR instr(IFNULL({alias}.condition_label,''), 'Używ') > 0
            ))
        ))"
    )
}

fn apply_profit_opts(
    conn: &Connection,
    mut row: ProfitabilityRow,
    opts: &ProfitabilityOpts,
) -> Result<ProfitabilityRow, DbError> {
    if let Some(purchase) = opts.purchase_grosze {
        row.purchase_grosze = purchase.max(0);
    }
    if let Some(platform) = opts.platform.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        if let Some(fee) = crate::db::settings::find_platform_fee(conn, platform)? {
            let (commission, payment) = crate::db::settings::fee_amounts(&fee, row.sale_grosze);
            row.bl_commission_grosze = commission;
            row.payment_fee_grosze = payment;
            row.shipping_grosze = crate::db::settings::platform_shipping_grosze(&fee, row.sale_grosze);
            row.packaging_grosze = fee.packaging_grosze;
            row.other_grosze = fee.other_grosze;
        }
    }
    if let Some(value) = opts.commission_grosze {
        row.bl_commission_grosze = value.max(0);
    }
    if let Some(value) = opts.shipping_grosze {
        row.shipping_grosze = value.max(0);
    }
    if let Some(value) = opts.packaging_grosze {
        row.packaging_grosze = value.max(0);
    }
    if let Some(value) = opts.other_grosze {
        row.other_grosze = value.max(0);
    }
    let ops = row
        .bl_commission_grosze
        .saturating_add(row.shipping_grosze)
        .saturating_add(row.packaging_grosze)
        .saturating_add(row.other_grosze)
        .saturating_add(row.payment_fee_grosze);
    row.min_price_grosze = min_viable_price_grosze(&[
        row.purchase_grosze,
        row.bl_commission_grosze,
        row.shipping_grosze,
        row.packaging_grosze,
        row.other_grosze,
        row.payment_fee_grosze,
    ])
    .unwrap_or(row.purchase_grosze);
    row.gross_profit_grosze = row.sale_grosze.saturating_sub(row.purchase_grosze);
    row.operating_profit_grosze = row
        .sale_grosze
        .saturating_sub(row.purchase_grosze)
        .saturating_sub(ops);
    row.margin_bps = margin_bps(
        row.sale_grosze,
        row.purchase_grosze
            .saturating_add(row.bl_commission_grosze)
            .saturating_add(row.shipping_grosze)
            .saturating_add(row.packaging_grosze)
            .saturating_add(row.other_grosze)
            .saturating_add(row.payment_fee_grosze),
    );
    Ok(row)
}

#[cfg(test)]
pub fn profitability(
    conn: &Connection,
    query: Option<&str>,
    include_wanted: bool,
    wanted_only: bool,
    location_id: Option<i64>,
) -> Result<Vec<ProfitabilityRow>, DbError> {
    profitability_opts(
        conn,
        query,
        include_wanted,
        wanted_only,
        location_id,
        &ProfitabilityOpts::default(),
    )
}

pub fn profitability_opts(
    conn: &Connection,
    query: Option<&str>,
    include_wanted: bool,
    wanted_only: bool,
    location_id: Option<i64>,
    opts: &ProfitabilityOpts,
) -> Result<Vec<ProfitabilityRow>, DbError> {
    backfill(conn)?;
    let cond_i = condition_sql("i");
    let cond_i2 = condition_sql("i2");
    let cond_i3 = condition_sql("i3");
    let sale_expr = match opts.price_source.as_deref().unwrap_or("") {
        "history" => format!(
            "COALESCE((SELECT SUM(si.sale_price_grosze) / NULLIF(COUNT(*), 0) FROM sale_items si
                    JOIN inventory_items i2 ON i2.id = si.inventory_item_id
                    WHERE i2.product_id = p.id
                      AND (?4 IS NULL OR i2.location_id = ?4)
                      {cond_i2}), 0)"
        ),
        "bl" => "COALESCE(NULLIF(p.bl_price_grosze, 0), 0)".into(),
        "bo" => "COALESCE(NULLIF(p.bo_price_grosze, 0), 0)".into(),
        "stored" => format!(
            "COALESCE((SELECT SUM(i3.market_value_grosze) / NULLIF(COUNT(*), 0)
                    FROM inventory_items i3
                    WHERE i3.product_id = p.id
                      AND IFNULL(i3.market_value_grosze, 0) > 0
                      AND (?4 IS NULL OR i3.location_id = ?4)
                      {cond_i3}), 0)"
        ),
        _ => format!(
            "COALESCE(
                   (SELECT SUM(si.sale_price_grosze) / NULLIF(COUNT(*), 0) FROM sale_items si
                    JOIN inventory_items i2 ON i2.id = si.inventory_item_id
                    WHERE i2.product_id = p.id
                      AND (?4 IS NULL OR i2.location_id = ?4)
                      {cond_i2}),
                   NULLIF(p.bl_price_grosze, 0),
                   NULLIF(p.bo_price_grosze, 0),
                   (SELECT SUM(i3.market_value_grosze) / NULLIF(COUNT(*), 0)
                    FROM inventory_items i3
                    WHERE i3.product_id = p.id
                      AND IFNULL(i3.market_value_grosze, 0) > 0
                      AND (?4 IS NULL OR i3.location_id = ?4)
                      {cond_i3}),
                   0
               )"
        ),
    };
    let sql = format!(
        "SELECT p.sku, p.name,
               COALESCE(
                   (SELECT SUM(i.purchase_price_grosze) / NULLIF(COUNT(*), 0)
                    FROM inventory_items i
                    WHERE i.product_id = p.id
                      AND (?4 IS NULL OR i.location_id = ?4)
                      {cond_i}),
                   CASE WHEN p.wanted = 1 THEN p.wanted_price_grosze END,
                   0
               ),
               {sale_expr},
               COALESCE((SELECT SUM(si.commission_grosze) / COUNT(*) FROM sale_items si
                         JOIN inventory_items i2 ON i2.id = si.inventory_item_id
                         WHERE i2.product_id = p.id
                           AND (?4 IS NULL OR i2.location_id = ?4)
                           {cond_i2}), 0),
               COALESCE((SELECT SUM(si.shipping_cost_grosze) / COUNT(*) FROM sale_items si
                         JOIN inventory_items i2 ON i2.id = si.inventory_item_id
                         WHERE i2.product_id = p.id
                           AND (?4 IS NULL OR i2.location_id = ?4)
                           {cond_i2}), 0),
               COALESCE((SELECT SUM(si.packaging_cost_grosze) / COUNT(*) FROM sale_items si
                         JOIN inventory_items i2 ON i2.id = si.inventory_item_id
                         WHERE i2.product_id = p.id
                           AND (?4 IS NULL OR i2.location_id = ?4)
                           {cond_i2}), 0),
               COALESCE((SELECT SUM(si.other_costs_grosze) / COUNT(*) FROM sale_items si
                         JOIN inventory_items i2 ON i2.id = si.inventory_item_id
                         WHERE i2.product_id = p.id
                           AND (?4 IS NULL OR i2.location_id = ?4)
                           {cond_i2}), 0)
        FROM products p
        WHERE (
            (?2 = 1 AND p.wanted = 1)
            OR (?2 = 0 AND (
                EXISTS (
                    SELECT 1 FROM inventory_items i
                    WHERE i.product_id = p.id
                      AND (?4 IS NULL OR i.location_id = ?4)
                      {cond_i}
                )
                OR (?1 = 1 AND p.wanted = 1)
            ))
        )
        AND (?3 IS NULL OR p.sku LIKE ?3 OR p.name LIKE ?3)
        ORDER BY p.sku LIMIT 200"
    );
    let mut stmt = conn.prepare(&sql)?;
    let like = query.map(|q| format!("%{q}%"));
    let include = i64::from(include_wanted);
    let only = i64::from(wanted_only);
    let condition = opts
        .condition
        .as_deref()
        .map(str::trim)
        .filter(|value| *value == "New" || *value == "Used");
    let mapper = |row: &rusqlite::Row<'_>| -> rusqlite::Result<ProfitabilityRow> {
        let purchase: i64 = row.get(2)?;
        let sale: i64 = row.get(3)?;
        let commission: i64 = row.get(4)?;
        let shipping: i64 = row.get(5)?;
        let packaging: i64 = row.get(6)?;
        let other: i64 = row.get(7)?;
        let ops = commission.saturating_add(shipping).saturating_add(packaging).saturating_add(other);
        let min_price = min_viable_price_grosze(&[purchase, commission, shipping, packaging, other])
            .unwrap_or(purchase);
        Ok(ProfitabilityRow {
            sku: row.get(0)?,
            name: row.get(1)?,
            purchase_grosze: purchase,
            sale_grosze: sale,
            bl_commission_grosze: commission,
            payment_fee_grosze: 0,
            packaging_grosze: packaging,
            shipping_grosze: shipping,
            other_grosze: other,
            gross_profit_grosze: sale.saturating_sub(purchase),
            operating_profit_grosze: sale.saturating_sub(purchase).saturating_sub(ops),
            margin_bps: margin_bps(sale, purchase),
            min_price_grosze: min_price,
        })
    };
    let mut rows = Vec::new();
    for row in stmt.query_map(params![include, only, like, location_id, condition], mapper)? {
        rows.push(apply_profit_opts(conn, row?, opts)?);
    }
    Ok(rows)
}

pub fn simulate_price(conn: &Connection, input: &PriceSimInput) -> Result<ProfitabilityRow, DbError> {
    let mut rows = profitability_opts(conn, Some(&input.sku), true, false, None, &input.opts)?;
    let mut row = rows
        .drain(..)
        .find(|r| r.sku.eq_ignore_ascii_case(input.sku.trim()))
        .ok_or_else(|| DbError::Business("Brak SKU w magazynie".into()))?;
    if input.sale_price_grosze < 0 {
        return Err(DbError::Business("Cena nie może być ujemna".into()));
    }
    row.sale_grosze = input.sale_price_grosze;
    apply_profit_opts(conn, row, &input.opts)
}

pub fn platform_channel_summary(conn: &Connection) -> Result<Vec<PlatformChannelSummary>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT COALESCE(NULLIF(TRIM(s.channel), ''), 'bez kanału') AS channel,
                COUNT(*) AS sales_count,
                COALESCE(SUM(si.sale_price_grosze), 0) AS revenue,
                COALESCE(SUM(si.commission_grosze), 0) AS commission,
                COALESCE(SUM(si.shipping_cost_grosze), 0) AS shipping,
                COALESCE(SUM(si.packaging_cost_grosze), 0) AS packaging,
                COALESCE(SUM(si.other_costs_grosze), 0) AS other,
                COALESCE(SUM(si.result_grosze), 0) AS result
         FROM sales s
         JOIN sale_items si ON si.sale_id = s.id
         WHERE s.reversed_at IS NULL
         GROUP BY channel
         ORDER BY result DESC, channel ASC",
    )?;
    let mut rows = Vec::new();
    for row in stmt.query_map([], |row| {
        Ok(PlatformChannelSummary {
            channel: row.get(0)?,
            sales_count: row.get(1)?,
            revenue_grosze: row.get(2)?,
            commission_grosze: row.get(3)?,
            shipping_grosze: row.get(4)?,
            packaging_grosze: row.get(5)?,
            other_grosze: row.get(6)?,
            result_grosze: row.get(7)?,
        })
    })? {
        rows.push(row?);
    }
    Ok(rows)
}

pub fn pit36(conn: &Connection, year: i32) -> Result<Pit36Report, DbError> {
    backfill(conn)?;
    let from = format!("{year}-01-01");
    let to = format!("{year}-12-31");
    let cfg = get_config(conn)?;
    let tax_revenue_grosze = sum_tax_revenue(conn, &from, &to)?;
    let tax_costs_grosze = tax_costs(conn, &from, &to, &cfg.cost_method)?;
    let tax_income = tax_income_grosze(tax_revenue_grosze, tax_costs_grosze)
        .map_err(|_| DbError::Business("Przepełnienie dochodu".into()))?;
    let sales = list_sales(conn, Some(&from), Some(&to), None, 10_000, 0)?;
    let purchases = list_purchases(conn, Some(&from), Some(&to), None, 10_000)?;
    let costs = list_costs(conn, Some(&from), Some(&to), 10_000)?;
    let mut costs_by_category: Vec<CategoryTotal> = COST_CATEGORIES
        .iter()
        .map(|cat| {
            let amount = costs
                .iter()
                .filter(|c| c.category == *cat && c.tax_deductible)
                .map(|c| c.amount_pln_grosze)
                .fold(0i64, i64::saturating_add);
            CategoryTotal {
                category: (*cat).into(),
                amount_grosze: amount,
            }
        })
        .filter(|c| c.amount_grosze != 0)
        .collect();
    let cogs = if cfg.cost_method == "incurred" {
        purchases
            .iter()
            .filter(|p| p.tax_deductible)
            .map(|p| p.line_total_grosze)
            .fold(0i64, i64::saturating_add)
    } else {
        // COGS już w tax_costs; pokaż jako kategorię pomocniczą
        tax_costs_grosze.saturating_sub(
            costs
                .iter()
                .filter(|c| c.tax_deductible && c.category != "lego_sets")
                .map(|c| c.amount_pln_grosze)
                .fold(0i64, i64::saturating_add),
        )
    };
    if cogs != 0 {
        costs_by_category.insert(
            0,
            CategoryTotal {
                category: "cogs_or_purchases".into(),
                amount_grosze: cogs,
            },
        );
    }
    Ok(Pit36Report {
        year,
        tax_revenue_grosze,
        tax_costs_grosze,
        tax_income_grosze: tax_income,
        costs_by_category,
        sales,
        purchases,
        disclaimer:
            "Zestawienie pomocnicze do PIT-36. Nie jest deklaracją podatkową. Wymaga weryfikacji."
                .into(),
    })
}

fn csv_escape(value: &str) -> String {
    if value.contains([',', '"', '\n', ';']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn grosze_pl(value: i64) -> String {
    let sign = if value < 0 { "-" } else { "" };
    let abs = value.unsigned_abs();
    format!("{sign}{},{:02}", abs / 100, abs % 100)
}

pub fn export_pit36(conn: &Connection, year: i32, dest: &Path, format: &str) -> Result<String, DbError> {
    let report = pit36(conn, year)?;
    if format == "xlsx" {
        write_xlsx(dest, &report)?;
    } else {
        write_csv(dest, &report)?;
    }
    Ok(dest.display().to_string())
}

fn line_skus(lines: &[AccountingDocLine], fallback: &str) -> String {
    if lines.is_empty() {
        fallback.to_string()
    } else {
        lines
            .iter()
            .map(|line| line.sku.as_str())
            .collect::<Vec<_>>()
            .join(" | ")
    }
}

fn line_names(lines: &[AccountingDocLine], fallback: &str) -> String {
    if lines.is_empty() {
        fallback.to_string()
    } else {
        lines
            .iter()
            .map(|line| line.name.as_str())
            .collect::<Vec<_>>()
            .join(" | ")
    }
}

fn write_csv(dest: &Path, report: &Pit36Report) -> Result<(), DbError> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut file = std::fs::File::create(dest)?;
    file.write_all(&[0xEF, 0xBB, 0xBF])?;
    writeln!(
        file,
        "PIT-36 pomocniczy;{};{}",
        report.year,
        csv_escape(&report.disclaimer)
    )?;
    writeln!(
        file,
        "przychód podatkowy;koszty;dochód"
    )?;
    writeln!(
        file,
        "{};{};{}",
        grosze_pl(report.tax_revenue_grosze),
        grosze_pl(report.tax_costs_grosze),
        grosze_pl(report.tax_income_grosze)
    )?;
    writeln!(file, "kategoria;kwota")?;
    for row in &report.costs_by_category {
        writeln!(file, "{};{}", csv_escape(&row.category), grosze_pl(row.amount_grosze))?;
    }
    writeln!(file, "sprzedaż")?;
    writeln!(file, "data;platforma;sku;nazwa;należy;podatkowy;cash;status")?;
    for row in &report.sales {
        writeln!(
            file,
            "{};{};{};{};{};{};{};{}",
            row.sale_date,
            csv_escape(&row.platform),
            csv_escape(&line_skus(&row.lines, &row.sku)),
            csv_escape(&line_names(&row.lines, &row.set_name)),
            grosze_pl(row.due_revenue_grosze),
            grosze_pl(row.tax_revenue_grosze),
            grosze_pl(row.cash_received_grosze),
            row.order_status
        )?;
    }
    writeln!(file, "zakupy")?;
    writeln!(file, "data;sklep;sku;kwota;KUP")?;
    for row in &report.purchases {
        writeln!(
            file,
            "{};{};{};{};{}",
            row.purchase_date,
            csv_escape(row.vendor.as_deref().unwrap_or("")),
            csv_escape(&line_skus(&row.lines, row.sku.as_deref().unwrap_or(""))),
            grosze_pl(row.line_total_grosze),
            if row.tax_deductible { "tak" } else { "nie" }
        )?;
    }
    Ok(())
}

fn write_xlsx(dest: &Path, report: &Pit36Report) -> Result<(), DbError> {
    let mut rows = vec![
        vec!["PIT-36 pomocniczy".into(), report.year.to_string(), report.disclaimer.clone()],
        vec!["przychód podatkowy".into(), "koszty".into(), "dochód".into()],
        vec![
            grosze_pl(report.tax_revenue_grosze),
            grosze_pl(report.tax_costs_grosze),
            grosze_pl(report.tax_income_grosze),
        ],
        vec!["kategoria".into(), "kwota".into()],
    ];
    for row in &report.costs_by_category {
        rows.push(vec![row.category.clone(), grosze_pl(row.amount_grosze)]);
    }
    rows.push(vec!["sprzedaż".into()]);
    rows.push(vec![
        "data".into(),
        "platforma".into(),
        "sku".into(),
        "nazwa".into(),
        "należy".into(),
        "podatkowy".into(),
        "cash".into(),
        "status".into(),
    ]);
    for row in &report.sales {
        rows.push(vec![
            row.sale_date.clone(),
            row.platform.clone(),
            line_skus(&row.lines, &row.sku),
            line_names(&row.lines, &row.set_name),
            grosze_pl(row.due_revenue_grosze),
            grosze_pl(row.tax_revenue_grosze),
            grosze_pl(row.cash_received_grosze),
            row.order_status.clone(),
        ]);
    }
    rows.push(vec!["zakupy".into()]);
    rows.push(vec![
        "data".into(),
        "sklep".into(),
        "sku".into(),
        "kwota".into(),
        "KUP".into(),
    ]);
    for row in &report.purchases {
        rows.push(vec![
            row.purchase_date.clone(),
            row.vendor.clone().unwrap_or_default(),
            line_skus(&row.lines, row.sku.as_deref().unwrap_or("")),
            grosze_pl(row.line_total_grosze),
            if row.tax_deductible { "tak" } else { "nie" }.into(),
        ]);
    }
    write_xlsx_store(dest, "PIT36", &rows)
}

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn sheet_xml(rows: &[Vec<String>]) -> String {
    let mut body = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>"#,
    );
    for (r_idx, row) in rows.iter().enumerate() {
        body.push_str(&format!("<row r=\"{}\">", r_idx + 1));
        for (c_idx, cell) in row.iter().enumerate() {
            let col = column_name(c_idx);
            body.push_str(&format!(
                "<c r=\"{col}{}\" t=\"inlineStr\"><is><t>{}</t></is></c>",
                r_idx + 1,
                xml_escape(cell)
            ));
        }
        body.push_str("</row>");
    }
    body.push_str("</sheetData></worksheet>");
    body
}

fn column_name(mut idx: usize) -> String {
    let mut out = String::new();
    loop {
        out.insert(0, (b'A' + (idx % 26) as u8) as char);
        if idx < 26 {
            break;
        }
        idx = idx / 26 - 1;
    }
    out
}

fn write_xlsx_store(dest: &Path, sheet_name: &str, rows: &[Vec<String>]) -> Result<(), DbError> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"#;
    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"#;
    let wb_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"#;
    let workbook = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="{}" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        xml_escape(sheet_name)
    );
    let sheet = sheet_xml(rows);
    let entries = [
        ("[Content_Types].xml", types.as_bytes()),
        ("_rels/.rels", rels.as_bytes()),
        ("xl/workbook.xml", workbook.as_bytes()),
        ("xl/_rels/workbook.xml.rels", wb_rels.as_bytes()),
        ("xl/worksheets/sheet1.xml", sheet.as_bytes()),
    ];
    let mut file = std::fs::File::create(dest)?;
    write_zip_store(&mut file, &entries)?;
    Ok(())
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in data {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn write_zip_store(file: &mut std::fs::File, entries: &[(&str, &[u8])]) -> Result<(), DbError> {
    let mut offset = 0u32;
    let mut central = Vec::new();
    for (name, data) in entries {
        let name_bytes = name.as_bytes();
        let crc = crc32(data);
        let size = data.len() as u32;
        let mut local = Vec::new();
        local.extend_from_slice(&0x04034b50u32.to_le_bytes());
        local.extend_from_slice(&20u16.to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes());
        local.extend_from_slice(&crc.to_le_bytes());
        local.extend_from_slice(&size.to_le_bytes());
        local.extend_from_slice(&size.to_le_bytes());
        local.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        local.extend_from_slice(&0u16.to_le_bytes());
        local.extend_from_slice(name_bytes);
        file.write_all(&local)?;
        file.write_all(data)?;

        central.extend_from_slice(&0x02014b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&crc.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&size.to_le_bytes());
        central.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u16.to_le_bytes());
        central.extend_from_slice(&0u32.to_le_bytes());
        central.extend_from_slice(&offset.to_le_bytes());
        central.extend_from_slice(name_bytes);

        offset += local.len() as u32 + size;
    }
    let central_start = offset;
    file.write_all(&central)?;
    let mut eocd = Vec::new();
    eocd.extend_from_slice(&0x06054b50u32.to_le_bytes());
    eocd.extend_from_slice(&0u16.to_le_bytes());
    eocd.extend_from_slice(&0u16.to_le_bytes());
    eocd.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    eocd.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    eocd.extend_from_slice(&(central.len() as u32).to_le_bytes());
    eocd.extend_from_slice(&central_start.to_le_bytes());
    eocd.extend_from_slice(&0u16.to_le_bytes());
    file.write_all(&eocd)?;
    Ok(())
}

pub fn add_doc(conn: &Connection, dest_dir: &Path, input: &AccountingDocInput) -> Result<AccountingDocRow, DbError> {
    validate_iso_date(&input.doc_date)?;
    let source = PathBuf::from(&input.source_path);
    if !source.is_file() {
        return Err(DbError::Business("Nie znaleziono pliku załącznika".into()));
    }
    std::fs::create_dir_all(dest_dir)?;
    let original = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("dokument")
        .to_string();
    let safe: String = original
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' })
        .collect();
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let stored_name = format!("{stamp}-{safe}.lw1");
    let dest = dest_dir.join(&stored_name);
    let plain = std::fs::read(&source)?;
    let sealed = crate::db::secret::seal_bytes(&plain)?;
    std::fs::write(&dest, sealed)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o600));
        let _ = std::fs::set_permissions(dest_dir, std::fs::Permissions::from_mode(0o700));
    }
    conn.execute(
        "INSERT INTO accounting_docs (doc_date, doc_type, amount_grosze, file_path, original_name, sale_id, purchase_id, cost_id, inventory_item_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            input.doc_date,
            input.doc_type.trim(),
            input.amount_grosze,
            dest.display().to_string(),
            original,
            input.sale_id,
            input.purchase_id,
            input.cost_id,
            input.inventory_item_id
        ],
    )?;
    let id = conn.last_insert_rowid();
    audit(conn, "doc", id, "create", None)?;
    get_doc(conn, id)
}

fn get_doc(conn: &Connection, id: i64) -> Result<AccountingDocRow, DbError> {
    conn.query_row(
        "SELECT id, doc_date, doc_type, amount_grosze, file_path, original_name, sale_id, purchase_id, cost_id, inventory_item_id
         FROM accounting_docs WHERE id = ?1",
        [id],
        map_doc,
    )
    .map_err(DbError::from)
}

fn map_doc(row: &rusqlite::Row<'_>) -> rusqlite::Result<AccountingDocRow> {
    Ok(AccountingDocRow {
        id: row.get(0)?,
        doc_date: row.get(1)?,
        doc_type: row.get(2)?,
        amount_grosze: row.get(3)?,
        file_path: row.get(4)?,
        original_name: row.get(5)?,
        sale_id: row.get(6)?,
        purchase_id: row.get(7)?,
        cost_id: row.get(8)?,
        inventory_item_id: row.get(9)?,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseDocMarks {
    pub purchase_ids: Vec<i64>,
    pub inventory_item_ids: Vec<i64>,
}

pub fn list_doc_marks(conn: &Connection) -> Result<PurchaseDocMarks, DbError> {
    let mut purchase_ids = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT DISTINCT purchase_id FROM accounting_docs WHERE purchase_id IS NOT NULL",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, i64>(0))?;
    for row in rows {
        purchase_ids.push(row?);
    }
    let mut inventory_item_ids = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT DISTINCT inventory_item_id FROM accounting_docs WHERE inventory_item_id IS NOT NULL",
    )?;
    let rows = stmt.query_map([], |row| row.get::<_, i64>(0))?;
    for row in rows {
        inventory_item_ids.push(row?);
    }
    Ok(PurchaseDocMarks {
        purchase_ids,
        inventory_item_ids,
    })
}

pub fn list_docs(conn: &Connection, limit: i64) -> Result<Vec<AccountingDocRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, doc_date, doc_type, amount_grosze, file_path, original_name, sale_id, purchase_id, cost_id, inventory_item_id
         FROM accounting_docs ORDER BY doc_date DESC, id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], map_doc)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn delete_doc(conn: &Connection, id: i64) -> Result<(), DbError> {
    let path: Option<String> = conn
        .query_row(
            "SELECT file_path FROM accounting_docs WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()?;
    let n = conn.execute("DELETE FROM accounting_docs WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(DbError::Business("Nie znaleziono dokumentu".into()));
    }
    if let Some(path) = path {
        let _ = std::fs::remove_file(path);
    }
    audit(conn, "doc", id, "delete", None)
}

const MAX_PREVIEW_BYTES: u64 = 20 * 1024 * 1024;

pub fn read_doc(conn: &Connection, id: i64) -> Result<AccountingDocPreview, DbError> {
    let row = get_doc(conn, id)?;
    let raw = std::fs::read(&row.file_path).map_err(|_| DbError::Business("Nie znaleziono pliku załącznika".into()))?;
    let plain = crate::db::secret::open_bytes(&raw)?;
    let file_name = row.original_name.unwrap_or_else(|| "dokument".into());
    preview_from_bytes(file_name, &plain)
}

pub fn read_preview_path(path: &str) -> Result<AccountingDocPreview, DbError> {
    let source = PathBuf::from(path);
    if !source.is_file() {
        return Err(DbError::Business("Nie znaleziono pliku załącznika".into()));
    }
    let meta = std::fs::metadata(&source)?;
    if meta.len() > MAX_PREVIEW_BYTES {
        return Err(DbError::Business("Plik za duży do podglądu (max 20 MB)".into()));
    }
    let plain = std::fs::read(&source)?;
    let file_name = source
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("plik")
        .to_string();
    preview_from_bytes(file_name, &plain)
}

fn preview_from_bytes(file_name: String, bytes: &[u8]) -> Result<AccountingDocPreview, DbError> {
    if bytes.len() as u64 > MAX_PREVIEW_BYTES {
        return Err(DbError::Business("Plik za duży do podglądu (max 20 MB)".into()));
    }
    Ok(AccountingDocPreview {
        mime_type: preview_mime(&file_name).into(),
        data_base64: base64_encode(bytes),
        file_name,
    })
}

fn preview_mime(file_name: &str) -> &'static str {
    let lower = file_name.to_ascii_lowercase();
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".jfif") {
        "image/jpeg"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".bmp") {
        "image/bmp"
    } else if lower.ends_with(".tif") || lower.ends_with(".tiff") {
        "image/tiff"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".avif") {
        "image/avif"
    } else if lower.ends_with(".ico") {
        "image/x-icon"
    } else if lower.ends_with(".heic") || lower.ends_with(".heif") {
        "image/heic"
    } else if lower.ends_with(".pdf") {
        "application/pdf"
    } else if lower.ends_with(".txt")
        || lower.ends_with(".csv")
        || lower.ends_with(".xml")
        || lower.ends_with(".html")
        || lower.ends_with(".htm")
        || lower.ends_with(".md")
        || lower.ends_with(".rtf")
    {
        "text/plain"
    } else {
        "application/octet-stream"
    }
}

fn base64_encode(bytes: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxPrivateRow {
    pub sale_id: Option<i64>,
    pub sale_date: String,
    pub purchase_date: Option<String>,
    pub sale_grosze: i64,
    pub cost_grosze: i64,
    pub taxable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxReport {
    pub year: i32,
    pub quarter: u8,
    pub dn_due_quarter_grosze: i64,
    pub dn_limit_grosze: i64,
    pub dn_received_grosze: i64,
    pub dn_costs_grosze: i64,
    pub dn_income_grosze: i64,
    pub other_income_grosze: i64,
    pub private_rows: Vec<TaxPrivateRow>,
    pub vat_status: String,
    pub vat_sales_grosze: i64,
    pub vat_limit_grosze: i64,
    pub pit_threshold_grosze: i64,
    pub pit_scale_note: String,
}

pub fn tax_report(conn: &Connection, year: i32) -> Result<TaxReport, DbError> {
    backfill(conn)?;
    let from = format!("{year}-01-01");
    let to = format!("{year}-12-31");
    let today = super::today_iso();
    let quarter = quarter_of_iso_date(&today).unwrap_or(1);
    let (q_from, q_to) = quarter_bounds(year, quarter);
    let limit = limit_for_year(conn, year)?;
    let cfg = get_config(conn)?;
    let dn_due_quarter_grosze = sum_due(conn, &q_from, &q_to)?;
    let dn_received_grosze = sum_tax_revenue(conn, &from, &to)?;
    let dn_costs_grosze = tax_costs(conn, &from, &to, &cfg.cost_method)?;
    let other_income_grosze: i64 = conn.query_row(
        "SELECT COALESCE(SUM(amount_grosze), 0) FROM activity_other_income
         WHERE income_date >= ?1 AND income_date <= ?2",
        params![from, to],
        |row| row.get(0),
    )?;
    let dn_income = tax_income_grosze(dn_received_grosze, dn_costs_grosze)
        .map_err(|_| DbError::Business("Przepełnienie dochodu".into()))?;
    let vat_status = get_setting(conn, "vat_status")?.unwrap_or_else(|| "exempt".into());
    let vat_sales_grosze: i64 = conn.query_row(
        "SELECT COALESCE(SUM(CASE WHEN cancelled = 1 THEN 0 ELSE line_total_grosze END), 0)
         FROM accounting_sales WHERE sale_date >= ?1 AND sale_date <= ?2",
        params![from, to],
        |row| row.get(0),
    )?;
    let (pit_threshold_grosze, vat_limit_grosze) = conn
        .query_row(
            "SELECT pit_threshold_grosze, vat_limit_grosze FROM tax_year_params WHERE year = ?1",
            [year],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
        )
        .optional()?
        .unwrap_or((12_000_000, 20_000_000));
    let pit_scale_note = if dn_income > pit_threshold_grosze {
        "Dochód powyżej progu 32%. To informacja, nie należny podatek.".into()
    } else {
        "Dochód w skali 12%. To informacja, nie należny podatek.".into()
    };
    let mut stmt = conn.prepare(
        "SELECT a.sale_id, a.sale_date,
                (SELECT MIN(i.purchase_date) FROM sale_items si
                 JOIN inventory_items i ON i.id = si.inventory_item_id
                 WHERE si.sale_id = a.sale_id),
                a.line_total_grosze + a.buyer_shipping_grosze - a.discount_grosze - a.refund_grosze,
                (SELECT COALESCE(SUM(i.purchase_price_grosze + i.allocated_extra_grosze), 0)
                 FROM sale_items si
                 JOIN inventory_items i ON i.id = si.inventory_item_id
                 WHERE si.sale_id = a.sale_id)
         FROM accounting_sales a
         WHERE a.sale_kind = 'PRIVATE_ASSET' AND a.cancelled = 0
           AND a.sale_date >= ?1 AND a.sale_date <= ?2
         ORDER BY a.sale_date, a.id",
    )?;
    let rows = stmt.query_map(params![from, to], |row| {
        let sale_date: String = row.get(1)?;
        let purchase_date: Option<String> = row.get(2)?;
        let taxable = match purchase_date.as_deref() {
            Some(bought) => sale_date.as_str()
                <= conn_private_deadline(bought).as_deref().unwrap_or("9999-12-31"),
            None => true,
        };
        Ok(TaxPrivateRow {
            sale_id: row.get(0)?,
            sale_date,
            purchase_date,
            sale_grosze: row.get(3)?,
            cost_grosze: row.get(4)?,
            taxable,
        })
    })?;
    let mut private_rows = Vec::new();
    for row in rows {
        private_rows.push(row?);
    }
    Ok(TaxReport {
        year,
        quarter,
        dn_due_quarter_grosze,
        dn_limit_grosze: limit.quarterly_limit_grosze,
        dn_received_grosze,
        dn_costs_grosze,
        dn_income_grosze: dn_income,
        other_income_grosze,
        private_rows,
        vat_status,
        vat_sales_grosze,
        vat_limit_grosze,
        pit_threshold_grosze,
        pit_scale_note,
    })
}

fn conn_private_deadline(purchase_date: &str) -> Option<String> {
    let year: i32 = purchase_date.get(0..4)?.parse().ok()?;
    let month: u32 = purchase_date.get(5..7)?.parse().ok()?;
    let mut y = year;
    let mut m = month + 6;
    if m > 12 {
        y += (m as i32 - 1) / 12;
        m = ((m - 1) % 12) + 1;
    }
    let last = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => {
            if y % 4 == 0 && (y % 100 != 0 || y % 400 == 0) {
                29
            } else {
                28
            }
        }
    };
    Some(format!("{y:04}-{m:02}-{last:02}"))
}

pub fn add_other_income(
    conn: &Connection,
    income_date: &str,
    amount_grosze: i64,
    description: Option<&str>,
) -> Result<i64, DbError> {
    validate_iso_date(income_date)?;
    if amount_grosze < 0 {
        return Err(DbError::Business("Kwota nie może być ujemna".into()));
    }
    conn.execute(
        "INSERT INTO activity_other_income (income_date, amount_grosze, description)
         VALUES (?1, ?2, ?3)",
        params![income_date, amount_grosze, description],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn set_vat_status(conn: &Connection, status: &str) -> Result<String, DbError> {
    let clean = match status {
        "active" | "review" | "exempt" => status,
        _ => return Err(DbError::Business("Nieznany status VAT".into())),
    };
    set_setting(conn, "vat_status", clean)?;
    Ok(clean.into())
}

pub fn list_audit(conn: &Connection, limit: i64) -> Result<Vec<AccountingAuditRow>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT id, entity_type, entity_id, action, payload, created_at
         FROM accounting_audit ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], |row| {
        Ok(AccountingAuditRow {
            id: row.get(0)?,
            entity_type: row.get(1)?,
            entity_id: row.get(2)?,
            action: row.get(3)?,
            payload: row.get(4)?,
            created_at: row.get(5)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn wipe_accounting(conn: &Connection) -> Result<(), DbError> {
    conn.execute_batch(
        "
        DELETE FROM accounting_audit;
        DELETE FROM accounting_docs;
        DELETE FROM accounting_costs;
        DELETE FROM accounting_purchases;
        DELETE FROM accounting_sales;
        ",
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::products::insert_product;
    use crate::db::Database;
    use crate::validation::purchase::PurchaseLineInput;
    use crate::validation::{
        validate_product_input, validate_purchase_input, validate_sale_input, CustomerDraft,
        ProductInput, PurchaseInput, SaleInput,
    };

    fn seed_product(conn: &Connection) -> i64 {
        insert_product(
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
        .unwrap()
    }

    #[test]
    fn dashboard_skips_wishlist_import_without_items() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO purchases (vendor, purchase_date, extra_costs_grosze, notes)
                 VALUES (NULL, '1970-01-01', 0, 'Import CSV KlockoRadar')",
                [],
            )?;
            let dash = dashboard(conn, "2026-01-01", "2026-12-31")?;
            assert_eq!(dash.limit.year, 2026);
            let snapshots: i64 =
                conn.query_row("SELECT COUNT(*) FROM accounting_purchases", [], |row| row.get(0))?;
            assert_eq!(snapshots, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn dashboard_reseeds_default_dn_limit_when_empty() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("DELETE FROM activity_limits", [])?;
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.limit.year, 2026);
            assert_eq!(dash.limit.quarterly_limit_grosze, 1_081_350);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn sale_links_without_duplicating_order() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap(),
            )?;
            let item_id: i64 = conn.query_row("SELECT id FROM inventory_items", [], |r| r.get(0))?;
            crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: item_id,
                    sale_date: "2026-02-01".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 30_000,
                    commission_grosze: 1_000,
                    shipping_cost_grosze: 500,
                    packaging_cost_grosze: 200,
                    other_costs_grosze: 0,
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
            let sales: i64 = conn.query_row("SELECT COUNT(*) FROM accounting_sales", [], |r| r.get(0))?;
            let purchases: i64 =
                conn.query_row("SELECT COUNT(*) FROM accounting_purchases", [], |r| r.get(0))?;
            assert_eq!(sales, 1);
            assert_eq!(purchases, 1);
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.due_revenue_grosze, 30_000);
            assert_eq!(dash.tax_revenue_grosze, 0);
            assert_eq!(dash.cash_received_grosze, 0);
            assert_eq!(dash.limit.quarterly_limit_grosze, 1_081_350);
            assert_eq!(dash.ceidg_required, false);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn snapshot_shipping_charged_ignores_seller_shipping_cost() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap(),
            )?;
            let item_id: i64 = conn.query_row("SELECT id FROM inventory_items", [], |r| r.get(0))?;
            let sale_id = crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: item_id,
                    sale_date: "2026-02-01".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 30_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 1_000,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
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
            let shipping_charged: i64 = conn.query_row(
                "SELECT shipping_charged_grosze FROM accounting_sales WHERE sale_id = ?1",
                [sale_id],
                |r| r.get(0),
            )?;
            assert_eq!(shipping_charged, 0);
            let result: i64 = conn.query_row(
                "SELECT result_grosze FROM sale_items WHERE sale_id = ?1",
                [sale_id],
                |r| r.get(0),
            )?;
            // 30000 - 20000 - 1000 = 9000
            assert_eq!(result, 9_000);
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.due_revenue_grosze, 30_000);

            crate::db::sales::update_sale(
                conn,
                sale_id,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: item_id,
                    sale_date: "2026-02-02".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 30_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 1_000,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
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
            let shipping_after: i64 = conn.query_row(
                "SELECT shipping_charged_grosze FROM accounting_sales WHERE sale_id = ?1",
                [sale_id],
                |r| r.get(0),
            )?;
            assert_eq!(shipping_after, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn return_and_limit_alerts_and_income() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Empik".into()),
                    purchase_date: "2026-01-02".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![10_000],
                    }],
                })
                .unwrap(),
            )?;
            let item_id: i64 = conn.query_row("SELECT id FROM inventory_items", [], |r| r.get(0))?;
            let sale_id = crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: item_id,
                    sale_date: "2026-01-20".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 540_675,
                    commission_grosze: 0,
                    shipping_cost_grosze: 0,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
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
            let acc_id: i64 =
                conn.query_row("SELECT id FROM accounting_sales WHERE sale_id = ?1", [sale_id], |r| {
                    r.get(0)
                })?;
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.alert_level, Some(50));
            update_sale(
                conn,
                acc_id,
                &AccountingSalePatch {
                    payment_date: None,
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: None,
                    order_status: Some("returned".into()),
                    fulfilled_date: None,
                    cash_received_grosze: None,
                    discount_grosze: None,
                    sale_kind: None,
                    refund_grosze: None,
                    buyer_shipping_grosze: None,
                    cancelled: Some(true),
                },
            )?;
            let after = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(after.due_revenue_grosze, 0);
            assert_eq!(after.tax_revenue_grosze, 0);
            create_cost(
                conn,
                &AccountingCostInput {
                    incurred_date: "2026-01-15".into(),
                    category: "packaging".into(),
                    amount_grosze: 500,
                    currency: Some("PLN".into()),
                    fx_rate_bps: None,
                    vendor: None,
                    document_number: None,
                    description: Some("folia".into()),
                    sale_id: None,
                    settlement_status: None,
                    tax_deductible: Some(true),
                    paid_date: None,
                },
            )?;
            let income = pit36(conn, 2026)?;
            assert_eq!(income.tax_revenue_grosze, 0);
            assert!(income.tax_costs_grosze >= 500);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn purchase_is_not_tax_cost_until_marked() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("LEGO".into()),
                    purchase_date: "2026-04-01".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![12_000],
                    }],
                })
                .unwrap(),
            )?;
            set_config(
                conn,
                &AccountingConfigPatch {
                    origin_pl: Some(true),
                    accounting_enabled: Some(true),
                    tax_year: Some(2026),
                    cost_method: Some("incurred".into()),
                    base_currency: None,
                    platforms: None,
                    alert_thresholds: None,
                },
            )?;
            let dash = dashboard(conn, "2026-04-01", "2026-06-30")?;
            assert_eq!(dash.tax_costs_grosze, 0);
            let pid: i64 = conn.query_row("SELECT id FROM accounting_purchases", [], |r| r.get(0))?;
            update_purchase(
                conn,
                pid,
                &AccountingPurchasePatch {
                    ean: None,
                    document_number: None,
                    document_type: None,
                    payment_date: None,
                    tax_deductible: Some(true),
                    notes: None,
                },
            )?;
            let after = dashboard(conn, "2026-04-01", "2026-06-30")?;
            assert_eq!(after.tax_costs_grosze, 12_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn purchase_avg_unit_cost_reads_as_integer_even_if_sqlite_stored_real() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-05-01".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 2,
                        unit_costs_grosze: vec![10_000, 20_000],
                    }],
                })
                .unwrap(),
            )?;
            let rows = list_purchases(conn, None, None, None, 10)?;
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0].qty, 2);
            assert_eq!(rows[0].unit_cost_grosze, 15_000);
            assert_eq!(rows[0].line_total_grosze, 30_000);

            conn.execute(
                "UPDATE accounting_purchases SET unit_cost_grosze = 123.4 WHERE id = ?1",
                [rows[0].id],
            )?;
            let again = list_purchases(conn, None, None, None, 10)?;
            assert_eq!(again[0].unit_cost_grosze, 123);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn sale_with_gift_writes_one_accounting_row() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            conn.execute(
                "INSERT INTO locations (name, kind) VALUES ('Gratis', 'PROMO')",
                [],
            )?;
            let stock_id = 1i64;
            let promo_id = 2i64;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(stock_id),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 2,
                        unit_costs_grosze: vec![20_000, 0],
                    }],
                })
                .unwrap(),
            )?;
            let ids: Vec<i64> = {
                let mut stmt = conn.prepare("SELECT id FROM inventory_items ORDER BY id")?;
                let rows = stmt.query_map([], |row| row.get(0))?;
                rows.collect::<Result<Vec<_>, _>>()?
            };
            assert_eq!(ids.len(), 2);
            crate::db::locations::move_item_location(conn, ids[1], Some(promo_id))?;
            crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: ids[0],
                    sale_date: "2026-02-01".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 30_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 1_200,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
                    customer_id: None,
                    customer: Some(CustomerDraft {
                        name: "Klient test".into(),
                        ..Default::default()
                    }),
                    gift_inventory_item_ids: vec![ids[1]],
                    extra_items: vec![],
                    payment_method: None,
                    shipping_method: None,
                    sale_kind: None,
                    shipping_charged_grosze: 0,
                })
                .unwrap(),
            )?;
            let sales: i64 =
                conn.query_row("SELECT COUNT(*) FROM accounting_sales", [], |r| r.get(0))?;
            assert_eq!(sales, 1);
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.due_revenue_grosze, 30_000);
            assert_eq!(dash.tax_revenue_grosze, 0);
            assert_eq!(dash.cash_received_grosze, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn deleted_finance_purchase_is_not_reseeded() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap(),
            )?;
            let acc_id: i64 =
                conn.query_row("SELECT id FROM accounting_purchases", [], |row| row.get(0))?;
            delete_purchase(conn, acc_id)?;
            backfill(conn)?;
            let left: i64 =
                conn.query_row("SELECT COUNT(*) FROM accounting_purchases", [], |row| row.get(0))?;
            let stock: i64 =
                conn.query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))?;
            assert_eq!(left, 0);
            assert_eq!(stock, 1);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn delete_purchases_removes_only_the_given_rows() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            let input = |date: &str| {
                validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: date.into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap()
            };
            crate::db::purchases::create_purchase(conn, &input("2026-01-10"))?;
            crate::db::purchases::create_purchase(conn, &input("2026-02-10"))?;
            let first: i64 = conn.query_row(
                "SELECT id FROM accounting_purchases ORDER BY purchase_date LIMIT 1",
                [],
                |row| row.get(0),
            )?;
            delete_purchases(conn, &[first])?;
            backfill(conn)?;
            let left: i64 =
                conn.query_row("SELECT COUNT(*) FROM accounting_purchases", [], |row| row.get(0))?;
            let stock: i64 =
                conn.query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))?;
            assert_eq!(left, 1);
            assert_eq!(stock, 2);
            let n = delete_purchases_filtered(conn, Some("2026-01-01"), Some("2026-12-31"), None)?;
            assert_eq!(n, 1);
            backfill(conn)?;
            let after: i64 =
                conn.query_row("SELECT COUNT(*) FROM accounting_purchases", [], |row| row.get(0))?;
            assert_eq!(after, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn snapshot_counts_sale_items_and_purchase_extra_costs() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 2_000,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 2,
                        unit_costs_grosze: vec![10_000, 10_000],
                    }],
                })
                .unwrap(),
            )?;
            let (qty, line, unit): (i64, i64, i64) = conn.query_row(
                "SELECT qty, line_total_grosze, unit_cost_grosze FROM accounting_purchases",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )?;
            assert_eq!(qty, 2);
            assert_eq!(line, 22_000);
            assert_eq!(unit, 11_000);

            let ids: Vec<i64> = {
                let mut stmt = conn.prepare("SELECT id FROM inventory_items ORDER BY id")?;
                let rows = stmt.query_map([], |row| row.get(0))?;
                rows.collect::<Result<Vec<_>, _>>()?
            };
            crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: ids[0],
                    sale_date: "2026-02-01".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 15_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 0,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
                    customer_id: None,
                    customer: Some(CustomerDraft {
                        name: "Klient test".into(),
                        ..Default::default()
                    }),
                    gift_inventory_item_ids: vec![],
                    extra_items: vec![crate::validation::sale::SaleLineInput {
                        inventory_item_id: ids[1],
                        sale_price_grosze: 15_000,
                    }],
                    payment_method: None,
                    shipping_method: None,
                    sale_kind: None,
                    shipping_charged_grosze: 0,
                })
                .unwrap(),
            )?;
            let (sale_qty, sale_line, sale_unit, sale_name): (i64, i64, i64, String) = conn.query_row(
                "SELECT qty, line_total_grosze, unit_price_grosze, set_name FROM accounting_sales",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )?;
            assert_eq!(sale_qty, 2);
            assert_eq!(sale_line, 30_000);
            assert_eq!(sale_unit, 15_000);
            assert_eq!(sale_name, "X-Wing");
            let listed = list_sales(conn, None, None, None, 10, 0)?;
            assert_eq!(listed[0].lines.len(), 1);
            assert_eq!(listed[0].lines[0].sku, "75301");
            assert_eq!(listed[0].lines[0].qty, 2);
            let other_id = insert_product(
                conn,
                &validate_product_input(&ProductInput {
                    sku: "10281".into(),
                    name: "Bonsai".into(),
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
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-11".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![
                        PurchaseLineInput {
                            product_id,
                            quantity: 1,
                            unit_costs_grosze: vec![10_000],
                        },
                        PurchaseLineInput {
                            product_id: other_id,
                            quantity: 1,
                            unit_costs_grosze: vec![8_000],
                        },
                    ],
                })
                .unwrap(),
            )?;
            let mixed = list_purchases(conn, None, None, None, 10)?;
            let mixed_row = mixed.iter().find(|row| row.lines.len() == 2).expect("mixed purchase");
            assert_eq!(mixed_row.lines[0].sku, "75301");
            assert_eq!(mixed_row.lines[1].sku, "10281");
            assert_eq!(mixed_row.qty, 2);
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.sets_sold, 2);
            assert_eq!(dash.tax_revenue_grosze, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn finance_module_handles_mixed_sku_qty_and_prices() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let stock = [
                ("20001", 5_000, 3),
                ("20002", 8_000, 2),
                ("20003", 12_000, 4),
                ("20004", 7_000, 2),
                ("20005", 9_000, 1),
                ("20006", 11_000, 3),
                ("20007", 6_000, 2),
                ("20008", 14_000, 1),
                ("20009", 4_000, 5),
                ("20010", 10_000, 2),
                ("20011", 13_000, 1),
                ("20012", 7_500, 2),
            ];
            let mut items: Vec<Vec<i64>> = Vec::new();
            for (sku, cost, qty) in stock {
                let product_id = insert_product(
                    conn,
                    &validate_product_input(&ProductInput {
                        sku: sku.into(),
                        name: format!("Zestaw {sku}"),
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
                crate::db::purchases::create_purchase(
                    conn,
                    &validate_purchase_input(&PurchaseInput {
                        vendor: Some("Smyths".into()),
                        purchase_date: "2026-01-10".into(),
                        order_number: None,
                        extra_costs_grosze: 0,
                        notes: None,
                        location_id: Some(1),
                        condition_label: None,
                        lines: vec![PurchaseLineInput {
                            product_id,
                            quantity: qty,
                            unit_costs_grosze: vec![cost; qty as usize],
                        }],
                    })
                    .unwrap(),
                )?;
                let mut stmt = conn.prepare(
                    "SELECT id FROM inventory_items WHERE product_id = ?1 ORDER BY id",
                )?;
                let ids = stmt
                    .query_map([product_id], |row| row.get(0))?
                    .collect::<Result<Vec<i64>, _>>()?;
                items.push(ids);
            }
            let sales_plan: [&[(usize, i64)]; 10] = [
                &[(0, 9_000), (0, 9_500)],
                &[(1, 15_000)],
                &[(2, 18_000), (2, 17_500), (2, 19_000)],
                &[(3, 11_000), (4, 14_000)],
                &[(5, 16_000), (5, 16_500)],
                &[(6, 10_000), (6, 10_500)],
                &[(7, 22_000)],
                &[(8, 7_000), (8, 7_000), (8, 7_000), (8, 7_000)],
                &[(9, 15_000), (10, 20_000)],
                &[(11, 12_000), (11, 12_500)],
            ];
            let mut used = vec![0usize; items.len()];
            let mut tax_revenue = 0i64;
            let mut tax_costs = 0i64;
            let mut sets_sold = 0i64;
            for (n, lines) in sales_plan.iter().enumerate() {
                let mut taken = Vec::new();
                for (product, price) in *lines {
                    let item_id = items[*product][used[*product]];
                    used[*product] += 1;
                    taken.push((item_id, *price, stock[*product].1));
                    tax_revenue += *price;
                    tax_costs += stock[*product].1;
                    sets_sold += 1;
                }
                let extra_items = taken[1..]
                    .iter()
                    .map(|(item_id, price, _)| crate::validation::sale::SaleLineInput {
                        inventory_item_id: *item_id,
                        sale_price_grosze: *price,
                    })
                    .collect();
                crate::db::sales::create_sale(
                    conn,
                    &validate_sale_input(&SaleInput {
                        inventory_item_id: taken[0].0,
                        sale_date: "2026-02-01".into(),
                        channel: Some("BrickLink".into()),
                        notes: None,
                        sale_price_grosze: taken[0].1,
                        commission_grosze: 0,
                        shipping_cost_grosze: 0,
                        packaging_cost_grosze: 0,
                        other_costs_grosze: 0,
                        customer_id: None,
                        customer: Some(CustomerDraft {
                            name: format!("Klient {}", n + 1),
                            ..Default::default()
                        }),
                        gift_inventory_item_ids: vec![],
                        extra_items,
                        payment_method: None,
                        shipping_method: None,
                        sale_kind: None,
                        shipping_charged_grosze: 0,
                    })
                    .unwrap(),
                )?;
            }
            let sales = list_sales(conn, Some("2026-01-01"), Some("2026-12-31"), None, 200, 0)?;
            let purchases = list_purchases(conn, Some("2026-01-01"), Some("2026-12-31"), None, 200)?;
            let profit = profitability(conn, None, false, false, None)?;
            let dash = dashboard(conn, "2026-01-01", "2026-12-31")?;
            assert_eq!(sales.len(), 10);
            assert_eq!(purchases.len(), 12);
            assert_eq!(profit.len(), 12);
            assert_eq!(dash.order_count, 10);
            assert_eq!(dash.sets_sold, sets_sold);
            assert_eq!(dash.tax_revenue_grosze, 0);
            assert_eq!(dash.tax_costs_grosze, tax_costs);
            assert_eq!(dash.tax_income_grosze, 0 - tax_costs);
            assert_eq!(dash.due_revenue_grosze, tax_revenue);
            let mixed = sales.iter().find(|row| row.lines.len() == 2 && row.lines[0].sku != row.lines[1].sku);
            assert!(mixed.is_some());
            let multi = sales.iter().find(|row| row.qty == 4).expect("qty 4 sale");
            assert_eq!(multi.lines[0].sku, "20009");
            assert_eq!(multi.lines[0].qty, 4);
            assert_eq!(multi.line_total_grosze, 28_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn pit_export_lists_every_sku() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let first = seed_product(conn);
            let second = insert_product(
                conn,
                &validate_product_input(&ProductInput {
                    sku: "10281".into(),
                    name: "Bonsai".into(),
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
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![
                        PurchaseLineInput {
                            product_id: first,
                            quantity: 1,
                            unit_costs_grosze: vec![10_000],
                        },
                        PurchaseLineInput {
                            product_id: second,
                            quantity: 1,
                            unit_costs_grosze: vec![8_000],
                        },
                    ],
                })
                .unwrap(),
            )?;
            let ids: Vec<i64> = {
                let mut stmt = conn.prepare("SELECT id FROM inventory_items ORDER BY id")?;
                let rows = stmt.query_map([], |row| row.get(0))?;
                rows.collect::<Result<Vec<_>, _>>()?
            };
            crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: ids[0],
                    sale_date: "2026-02-01".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 15_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 0,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
                    customer_id: None,
                    customer: Some(CustomerDraft {
                        name: "Klient test".into(),
                        ..Default::default()
                    }),
                    gift_inventory_item_ids: vec![],
                    extra_items: vec![crate::validation::sale::SaleLineInput {
                        inventory_item_id: ids[1],
                        sale_price_grosze: 12_000,
                    }],
                    payment_method: None,
                    shipping_method: None,
                    sale_kind: None,
                    shipping_charged_grosze: 0,
                })
                .unwrap(),
            )?;
            let dir = tempfile::tempdir().unwrap();
            let csv = dir.path().join("pit.csv");
            export_pit36(conn, 2026, &csv, "csv")?;
            let text = std::fs::read_to_string(&csv).unwrap();
            assert!(text.contains("75301 | 10281"));
            assert!(text.contains("X-Wing | Bonsai"));
            let xlsx = dir.path().join("pit.xlsx");
            export_pit36(conn, 2026, &xlsx, "xlsx")?;
            let file = std::fs::File::open(&xlsx).unwrap();
            let mut zip = zip::ZipArchive::new(file).unwrap();
            let mut sheet = zip.by_name("xl/worksheets/sheet1.xml").unwrap();
            let mut xml = String::new();
            std::io::Read::read_to_string(&mut sheet, &mut xml).unwrap();
            assert!(xml.contains("75301 | 10281"));
            assert!(xml.contains("X-Wing | Bonsai"));
            assert!(xml.contains("zakupy"));
            assert!(xml.contains("Smyths"));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn profitability_can_show_wishlist_only() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let stock_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id: stock_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap(),
            )?;
            let wanted_id = insert_product(
                conn,
                &validate_product_input(&ProductInput {
                    sku: "10281".into(),
                    name: "Bonsai".into(),
                    product_type: "SET".into(),
                    series: None,
                    release_year: None,
                    piece_count: None,
                    image_path: None,
                    description: None,
                    notes: None,
                    wanted: true,
                    wanted_price_grosze: Some(15_000),
                    wanted_qty: Some(1),
                })
                .unwrap(),
            )?;
            crate::db::products::mark_wanted(conn, wanted_id, true, Some(15_000))?;
            conn.execute(
                "UPDATE products SET bl_price_grosze = 22_000 WHERE id = ?1",
                [wanted_id],
            )?;
            conn.execute(
                "UPDATE products SET bl_price_grosze = 25_000 WHERE sku = '75301'",
                [],
            )?;
            let stock = profitability(conn, None, false, false, None)?;
            assert_eq!(stock.iter().map(|row| row.sku.as_str()).collect::<Vec<_>>(), vec!["75301"]);
            assert_eq!(stock[0].sale_grosze, 25_000);
            assert_eq!(stock[0].margin_bps, Some(2_000));
            let both = profitability(conn, None, true, false, None)?;
            assert_eq!(both.len(), 2);
            let only = profitability(conn, None, false, true, None)?;
            assert_eq!(only.len(), 1);
            assert_eq!(only[0].sku, "10281");
            assert_eq!(only[0].purchase_grosze, 15_000);
            assert_eq!(only[0].sale_grosze, 22_000);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn profitability_filters_by_location() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            conn.execute("INSERT INTO locations (name) VALUES ('Piwnica')", [])?;
            let stock_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id: stock_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap(),
            )?;
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-11".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(2),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id: stock_id,
                        quantity: 1,
                        unit_costs_grosze: vec![10_000],
                    }],
                })
                .unwrap(),
            )?;
            let all = profitability(conn, None, false, false, None)?;
            assert_eq!(all.len(), 1);
            assert_eq!(all[0].purchase_grosze, 15_000);
            let home = profitability(conn, None, false, false, Some(1))?;
            assert_eq!(home.len(), 1);
            assert_eq!(home[0].purchase_grosze, 20_000);
            let cellar = profitability(conn, None, false, false, Some(2))?;
            assert_eq!(cellar.len(), 1);
            assert_eq!(cellar[0].purchase_grosze, 10_000);
            let missing = profitability(conn, None, false, false, Some(99))?;
            assert!(missing.is_empty());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn profitability_uses_platform_fees() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let stock_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Smyths".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: Some("New".into()),
                    lines: vec![PurchaseLineInput {
                        product_id: stock_id,
                        quantity: 1,
                        unit_costs_grosze: vec![20_000],
                    }],
                })
                .unwrap(),
            )?;
            conn.execute(
                "UPDATE products SET bl_price_grosze = 30_000 WHERE sku = '75301'",
                [],
            )?;
            let rows = profitability_opts(
                conn,
                None,
                false,
                false,
                None,
                &ProfitabilityOpts {
                    platform: Some("Allegro".into()),
                    price_source: Some("bl".into()),
                    ..ProfitabilityOpts::default()
                },
            )?;
            assert_eq!(rows.len(), 1);
            assert_eq!(rows[0].sale_grosze, 30_000);
            assert_eq!(rows[0].bl_commission_grosze, 1_845 + 49);
            assert_eq!(rows[0].shipping_grosze, 999);
            assert_eq!(rows[0].min_price_grosze, 20_000 + 1_845 + 49 + 999);
            assert_eq!(rows[0].margin_bps, Some((30_000 - 20_000 - 1_845 - 49 - 999) * 10_000 / 30_000));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn tax_rules_cover_shipping_private_and_limit() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Empik".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 2,
                        unit_costs_grosze: vec![10_000, 10_000],
                    }],
                })
                .unwrap(),
            )?;
            let ids: Vec<i64> = {
                let mut stmt = conn.prepare("SELECT id FROM inventory_items ORDER BY id")?;
                let rows = stmt.query_map([], |r| r.get(0))?;
                rows.collect::<Result<Vec<_>, _>>()?
            };
            let sale_id = crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: ids[0],
                    sale_date: "2026-02-01".into(),
                    channel: Some("BrickLink".into()),
                    notes: None,
                    sale_price_grosze: 30_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 800,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
                    customer_id: None,
                    customer: Some(CustomerDraft {
                        name: "Klient test".into(),
                        ..Default::default()
                    }),
                    gift_inventory_item_ids: vec![],
                    extra_items: vec![],
                    payment_method: None,
                    shipping_method: None,
                    sale_kind: Some("UNREGISTERED_ACTIVITY".into()),
                    shipping_charged_grosze: 1_500,
                })
                .unwrap(),
            )?;
            let dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(dash.due_revenue_grosze, 31_500);
            assert_eq!(dash.tax_revenue_grosze, 0);
            let acc_id: i64 = conn.query_row(
                "SELECT id FROM accounting_sales WHERE sale_id = ?1",
                [sale_id],
                |r| r.get(0),
            )?;
            update_sale(
                conn,
                acc_id,
                &AccountingSalePatch {
                    payment_date: Some("2026-02-03".into()),
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: Some("paid".into()),
                    order_status: None,
                    fulfilled_date: None,
                    cash_received_grosze: Some(31_500),
                    discount_grosze: None,
                    sale_kind: None,
                    refund_grosze: None,
                    buyer_shipping_grosze: None,
                    cancelled: None,
                },
            )?;
            let paid = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(paid.tax_revenue_grosze, 31_500);

            crate::db::sales::create_sale(
                conn,
                &validate_sale_input(&SaleInput {
                    inventory_item_id: ids[1],
                    sale_date: "2026-03-01".into(),
                    channel: Some("OLX".into()),
                    notes: None,
                    sale_price_grosze: 12_000,
                    commission_grosze: 0,
                    shipping_cost_grosze: 0,
                    packaging_cost_grosze: 0,
                    other_costs_grosze: 0,
                    customer_id: None,
                    customer: Some(CustomerDraft {
                        name: "Prywatny".into(),
                        ..Default::default()
                    }),
                    gift_inventory_item_ids: vec![],
                    extra_items: vec![],
                    payment_method: None,
                    shipping_method: None,
                    sale_kind: Some("PRIVATE_ASSET".into()),
                    shipping_charged_grosze: 0,
                })
                .unwrap(),
            )?;
            let after_private = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(after_private.due_revenue_grosze, 31_500);
            let report = tax_report(conn, 2026)?;
            assert_eq!(report.dn_limit_grosze, 1_081_350);
            assert_eq!(report.private_rows.len(), 1);
            assert!(report.private_rows[0].taxable);
            update_sale(
                conn,
                acc_id,
                &AccountingSalePatch {
                    payment_date: None,
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: None,
                    order_status: None,
                    fulfilled_date: None,
                    cash_received_grosze: None,
                    discount_grosze: None,
                    sale_kind: Some("PRIVATE_ASSET".into()),
                    refund_grosze: None,
                    buyer_shipping_grosze: None,
                    cancelled: None,
                },
            )?;
            let kind: String = conn.query_row(
                "SELECT sale_kind FROM accounting_sales WHERE id = ?1",
                [acc_id],
                |r| r.get(0),
            )?;
            assert_eq!(kind, "PRIVATE_ASSET");
            Ok(())
        })
        .unwrap();
    }

    fn tax_sale(
        conn: &Connection,
        item_id: i64,
        date: &str,
        price: i64,
        kind: &str,
        buyer_shipping: i64,
        commission: i64,
        courier: i64,
    ) -> i64 {
        crate::db::sales::create_sale(
            conn,
            &validate_sale_input(&SaleInput {
                inventory_item_id: item_id,
                sale_date: date.into(),
                channel: Some("BrickLink".into()),
                notes: None,
                sale_price_grosze: price,
                commission_grosze: commission,
                shipping_cost_grosze: courier,
                packaging_cost_grosze: 0,
                other_costs_grosze: 0,
                customer_id: None,
                customer: Some(CustomerDraft {
                    name: "Klient test".into(),
                    ..Default::default()
                }),
                gift_inventory_item_ids: vec![],
                extra_items: vec![],
                payment_method: None,
                shipping_method: None,
                sale_kind: Some(kind.into()),
                shipping_charged_grosze: buyer_shipping,
            })
            .unwrap(),
        )
        .unwrap()
    }

    fn acc_id(conn: &Connection, sale_id: i64) -> i64 {
        conn.query_row(
            "SELECT id FROM accounting_sales WHERE sale_id = ?1",
            [sale_id],
            |r| r.get(0),
        )
        .unwrap()
    }

    fn pay_sale(conn: &Connection, sale_id: i64, date: &str, cash: i64) {
        update_sale(
            conn,
            acc_id(conn, sale_id),
            &AccountingSalePatch {
                payment_date: Some(date.into()),
                platform: None,
                order_number: None,
                buyer: None,
                shipping_charged_grosze: None,
                payment_status: Some("paid".into()),
                order_status: None,
                fulfilled_date: None,
                cash_received_grosze: Some(cash),
                discount_grosze: None,
                sale_kind: None,
                refund_grosze: None,
                buyer_shipping_grosze: None,
                cancelled: None,
            },
        )
        .unwrap();
    }

    #[test]
    fn tax_fourteen_cases_and_accepted_extras() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
            let product_id = seed_product(conn);
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("Empik".into()),
                    purchase_date: "2026-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 12,
                        unit_costs_grosze: vec![10_000; 12],
                    }],
                })
                .unwrap(),
            )?;
            crate::db::purchases::create_purchase(
                conn,
                &validate_purchase_input(&PurchaseInput {
                    vendor: Some("OLX".into()),
                    purchase_date: "2025-01-10".into(),
                    order_number: None,
                    extra_costs_grosze: 0,
                    notes: None,
                    location_id: Some(1),
                    condition_label: None,
                    lines: vec![PurchaseLineInput {
                        product_id,
                        quantity: 1,
                        unit_costs_grosze: vec![8_000],
                    }],
                })
                .unwrap(),
            )?;
            let ids: Vec<i64> = {
                let mut stmt = conn.prepare("SELECT id FROM inventory_items ORDER BY id")?;
                let rows = stmt.query_map([], |r| r.get(0))?;
                rows.collect::<Result<Vec<_>, _>>()?
            };

            let paid_same = tax_sale(conn, ids[0], "2026-02-01", 30_000, "UNREGISTERED_ACTIVITY", 1_500, 0, 800);
            let unpaid = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(unpaid.due_revenue_grosze, 31_500);
            assert_eq!(unpaid.tax_revenue_grosze, 0);

            pay_sale(conn, paid_same, "2026-02-03", 31_500);
            let paid = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(paid.tax_revenue_grosze, 31_500);

            let next_q = tax_sale(conn, ids[1], "2026-03-20", 20_000, "UNREGISTERED_ACTIVITY", 0, 0, 0);
            let q1 = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(q1.due_revenue_grosze, 51_500);
            assert_eq!(q1.tax_revenue_grosze, 31_500);
            pay_sale(conn, next_q, "2026-04-02", 20_000);
            let q2 = dashboard(conn, "2026-04-01", "2026-06-30")?;
            assert_eq!(q2.tax_revenue_grosze, 20_000);

            let full = tax_sale(conn, ids[2], "2026-02-10", 12_000, "UNREGISTERED_ACTIVITY", 0, 0, 0);
            pay_sale(conn, full, "2026-02-11", 12_000);
            update_sale(
                conn,
                acc_id(conn, full),
                &AccountingSalePatch {
                    payment_date: None,
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: None,
                    order_status: Some("returned".into()),
                    fulfilled_date: None,
                    cash_received_grosze: None,
                    discount_grosze: None,
                    sale_kind: None,
                    refund_grosze: None,
                    buyer_shipping_grosze: None,
                    cancelled: Some(true),
                },
            )?;
            let after_full = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(after_full.due_revenue_grosze, 51_500);

            let partial = tax_sale(conn, ids[3], "2026-02-12", 10_000, "UNREGISTERED_ACTIVITY", 0, 0, 0);
            pay_sale(conn, partial, "2026-02-13", 10_000);
            update_sale(
                conn,
                acc_id(conn, partial),
                &AccountingSalePatch {
                    payment_date: None,
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: None,
                    order_status: None,
                    fulfilled_date: None,
                    cash_received_grosze: None,
                    discount_grosze: None,
                    sale_kind: None,
                    refund_grosze: Some(2_500),
                    buyer_shipping_grosze: None,
                    cancelled: None,
                },
            )?;
            let after_partial = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert_eq!(after_partial.due_revenue_grosze, 59_000);
            assert_eq!(after_partial.tax_revenue_grosze, 39_000);

            let over = tax_sale(conn, ids[4], "2026-02-14", 1_200_000, "UNREGISTERED_ACTIVITY", 0, 0, 0);
            let over_dash = dashboard(conn, "2026-01-01", "2026-03-31")?;
            assert!(over_dash.due_revenue_quarter_grosze > 1_081_350);
            assert!(over_dash.usage_pct >= 100);
            update_sale(
                conn,
                acc_id(conn, over),
                &AccountingSalePatch {
                    payment_date: None,
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: None,
                    order_status: Some("cancelled".into()),
                    fulfilled_date: None,
                    cash_received_grosze: None,
                    discount_grosze: None,
                    sale_kind: None,
                    refund_grosze: None,
                    buyer_shipping_grosze: None,
                    cancelled: Some(true),
                },
            )?;

            let old_private = ids[12];
            tax_sale(conn, old_private, "2026-02-15", 15_000, "PRIVATE_ASSET", 0, 0, 0);
            let after_old_private = tax_report(conn, 2026)?;
            assert_eq!(after_old_private.private_rows.len(), 1);
            assert!(!after_old_private.private_rows[0].taxable);
            assert_eq!(dashboard(conn, "2026-01-01", "2026-03-31")?.due_revenue_grosze, 59_000);

            tax_sale(conn, ids[5], "2026-02-16", 18_000, "PRIVATE_ASSET", 500, 0, 0);
            let young_private = tax_report(conn, 2026)?;
            assert_eq!(young_private.private_rows.len(), 2);
            assert!(young_private.private_rows.iter().any(|row| row.taxable && row.sale_grosze == 18_500));
            assert_eq!(dashboard(conn, "2026-01-01", "2026-03-31")?.due_revenue_grosze, 59_000);
            assert_eq!(young_private.dn_received_grosze, 39_000 + 20_000 + 18_500);

            set_setting(conn, COST_METHOD_KEY, "incurred")?;
            let unmarked = tax_costs(conn, "2026-01-01", "2026-12-31", "incurred")?;
            assert_eq!(unmarked, 0);
            let purchase_row: i64 = conn.query_row(
                "SELECT id FROM accounting_purchases ORDER BY id LIMIT 1",
                [],
                |r| r.get(0),
            )?;
            update_purchase(
                conn,
                purchase_row,
                &AccountingPurchasePatch {
                    ean: None,
                    document_number: None,
                    document_type: None,
                    payment_date: Some("2026-01-12".into()),
                    tax_deductible: Some(true),
                    notes: None,
                },
            )?;
            assert_eq!(tax_costs(conn, "2026-01-01", "2026-12-31", "incurred")?, 120_000);

            tax_sale(conn, ids[6], "2026-02-18", 22_000, "UNREGISTERED_ACTIVITY", 1_000, 700, 900);
            let ship = dashboard(conn, "2026-02-18", "2026-02-18")?;
            assert_eq!(ship.due_revenue_grosze, 23_000);

            create_cost(
                conn,
                &AccountingCostInput {
                    incurred_date: "2026-02-18".into(),
                    category: "shipping".into(),
                    amount_grosze: 900,
                    currency: Some("PLN".into()),
                    fx_rate_bps: None,
                    vendor: None,
                    document_number: None,
                    description: Some("kurier".into()),
                    sale_id: None,
                    settlement_status: None,
                    tax_deductible: Some(false),
                    paid_date: Some("2026-02-18".into()),
                },
            )?;
            assert_eq!(tax_costs(conn, "2026-01-01", "2026-12-31", "incurred")?, 120_000);

            create_cost(
                conn,
                &AccountingCostInput {
                    incurred_date: "2026-02-18".into(),
                    category: "bl_commission".into(),
                    amount_grosze: 700,
                    currency: Some("PLN".into()),
                    fx_rate_bps: None,
                    vendor: None,
                    document_number: Some("FV-1".into()),
                    description: None,
                    sale_id: None,
                    settlement_status: None,
                    tax_deductible: Some(true),
                    paid_date: Some("2026-03-01".into()),
                },
            )?;
            assert_eq!(tax_costs(conn, "2026-01-01", "2026-02-28", "incurred")?, 120_000);
            assert_eq!(tax_costs(conn, "2026-03-01", "2026-03-31", "incurred")?, 700);
            assert_eq!(tax_costs(conn, "2026-01-01", "2026-12-31", "incurred")?, 120_700);

            upsert_limit(
                conn,
                &ActivityLimitInput {
                    year: 2027,
                    min_wage_grosze: 495_000,
                    multiplier_pct: 225,
                    notes: Some("2027".into()),
                },
            )?;
            assert_eq!(tax_report(conn, 2026)?.dn_limit_grosze, 1_081_350);
            assert_eq!(tax_report(conn, 2027)?.dn_limit_grosze, 1_113_750);

            let change = tax_sale(conn, ids[7], "2026-02-20", 11_000, "UNREGISTERED_ACTIVITY", 0, 0, 0);
            assert_eq!(dashboard(conn, "2026-02-20", "2026-02-20")?.due_revenue_grosze, 11_000);
            update_sale(
                conn,
                acc_id(conn, change),
                &AccountingSalePatch {
                    payment_date: None,
                    platform: None,
                    order_number: None,
                    buyer: None,
                    shipping_charged_grosze: None,
                    payment_status: None,
                    order_status: None,
                    fulfilled_date: None,
                    cash_received_grosze: None,
                    discount_grosze: None,
                    sale_kind: Some("PRIVATE_ASSET".into()),
                    refund_grosze: None,
                    buyer_shipping_grosze: None,
                    cancelled: None,
                },
            )?;
            assert_eq!(dashboard(conn, "2026-02-20", "2026-02-20")?.due_revenue_grosze, 0);
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn read_doc_returns_original_invoice_bytes() {
        let db = Database::open_in_memory().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("paragon.txt");
        std::fs::write(&source, b"paragon 12 zl").unwrap();
        db.with_conn(|conn| {
            let row = add_doc(
                conn,
                dir.path(),
                &AccountingDocInput {
                    doc_date: "2026-12-31".into(),
                    doc_type: "Paragon".into(),
                    amount_grosze: None,
                    source_path: source.display().to_string(),
                    sale_id: None,
                    purchase_id: None,
                    cost_id: None,
                    inventory_item_id: None,
                },
            )?;
            let preview = read_doc(conn, row.id)?;
            assert_eq!(preview.file_name, "paragon.txt");
            assert_eq!(preview.mime_type, "text/plain");
            use base64::Engine;
            let decoded = base64::engine::general_purpose::STANDARD
                .decode(preview.data_base64)
                .unwrap();
            assert_eq!(decoded, b"paragon 12 zl");
            Ok(())
        })
        .unwrap();
    }
}
