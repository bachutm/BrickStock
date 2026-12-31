use crate::db::{
    accounting::{
        self, AccountingConfig, AccountingConfigPatch, AccountingCostInput, AccountingCostRow,
        AccountingDashboard, AccountingDocInput, AccountingDocRow, PurchaseDocMarks, AccountingPurchasePatch,
        AccountingPurchaseRow, AccountingSalePatch, AccountingSaleRow, AccountingAuditRow,
        ActivityLimit, ActivityLimitInput, Pit36Report, PlatformChannelSummary, PriceSimInput,
        ProfitabilityOpts, ProfitabilityRow, TaxReport,
    },
    Database, DbError,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AccountingServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
}

fn docs_dir(db: &Database) -> std::path::PathBuf {
    db.accounting_docs_dir()
}

pub fn get_config(db: &Database) -> Result<AccountingConfig, AccountingServiceError> {
    Ok(db.with_conn(accounting::get_config)?)
}

pub fn set_config(
    db: &Database,
    patch: AccountingConfigPatch,
) -> Result<AccountingConfig, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::set_config(conn, &patch))?)
}

pub fn dashboard(
    db: &Database,
    from_date: String,
    to_date: String,
) -> Result<AccountingDashboard, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::dashboard(conn, &from_date, &to_date))?)
}

pub fn list_sales(
    db: &Database,
    from_date: Option<String>,
    to_date: Option<String>,
    query: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<AccountingSaleRow>, AccountingServiceError> {
    Ok(db.with_conn(|conn| {
        accounting::list_sales(
            conn,
            from_date.as_deref(),
            to_date.as_deref(),
            query.as_deref(),
            limit.unwrap_or(200).clamp(1, 1000),
            offset.unwrap_or(0).max(0),
        )
    })?)
}

pub fn update_sale(
    db: &Database,
    id: i64,
    patch: AccountingSalePatch,
) -> Result<AccountingSaleRow, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::update_sale(conn, id, &patch))?)
}

pub fn list_purchases(
    db: &Database,
    from_date: Option<String>,
    to_date: Option<String>,
    query: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<AccountingPurchaseRow>, AccountingServiceError> {
    Ok(db.with_conn(|conn| {
        accounting::list_purchases(
            conn,
            from_date.as_deref(),
            to_date.as_deref(),
            query.as_deref(),
            limit.unwrap_or(200).clamp(1, 1000),
        )
    })?)
}

pub fn update_purchase(
    db: &Database,
    id: i64,
    patch: AccountingPurchasePatch,
) -> Result<AccountingPurchaseRow, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::update_purchase(conn, id, &patch))?)
}

pub fn delete_purchase(db: &Database, id: i64) -> Result<(), AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::delete_purchase(conn, id))?)
}

pub fn delete_purchases(db: &Database, ids: &[i64]) -> Result<i64, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::delete_purchases(conn, ids))?)
}

pub fn delete_purchases_filtered(
    db: &Database,
    from_date: Option<String>,
    to_date: Option<String>,
    query: Option<String>,
) -> Result<i64, AccountingServiceError> {
    Ok(db.with_conn(|conn| {
        accounting::delete_purchases_filtered(
            conn,
            from_date.as_deref(),
            to_date.as_deref(),
            query.as_deref(),
        )
    })?)
}

pub fn list_costs(
    db: &Database,
    from_date: Option<String>,
    to_date: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<AccountingCostRow>, AccountingServiceError> {
    Ok(db.with_conn(|conn| {
        accounting::list_costs(
            conn,
            from_date.as_deref(),
            to_date.as_deref(),
            limit.unwrap_or(200).clamp(1, 1000),
        )
    })?)
}

pub fn create_cost(
    db: &Database,
    input: AccountingCostInput,
) -> Result<AccountingCostRow, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::create_cost(conn, &input))?)
}

pub fn update_cost(
    db: &Database,
    id: i64,
    input: AccountingCostInput,
) -> Result<AccountingCostRow, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::update_cost(conn, id, &input))?)
}

pub fn delete_cost(db: &Database, id: i64) -> Result<(), AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::delete_cost(conn, id))?)
}

pub fn profitability(
    db: &Database,
    query: Option<String>,
    include_wanted: bool,
    wanted_only: bool,
    location_id: Option<i64>,
    opts: ProfitabilityOpts,
) -> Result<Vec<ProfitabilityRow>, AccountingServiceError> {
    Ok(db.with_conn(|conn| {
        accounting::profitability_opts(
            conn,
            query.as_deref(),
            include_wanted,
            wanted_only,
            location_id,
            &opts,
        )
    })?)
}

pub fn platform_channel_summary(
    db: &Database,
) -> Result<Vec<PlatformChannelSummary>, AccountingServiceError> {
    Ok(db.with_conn(accounting::platform_channel_summary)?)
}

pub fn simulate_price(
    db: &Database,
    input: PriceSimInput,
) -> Result<ProfitabilityRow, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::simulate_price(conn, &input))?)
}

pub fn pit36(db: &Database, year: i32) -> Result<Pit36Report, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::pit36(conn, year))?)
}

pub fn export_pit36(
    db: &Database,
    year: i32,
    path: String,
    format: String,
) -> Result<String, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::export_pit36(conn, year, path.as_ref(), &format))?)
}

pub fn list_limits(db: &Database) -> Result<Vec<ActivityLimit>, AccountingServiceError> {
    Ok(db.with_conn(accounting::list_limits)?)
}

pub fn upsert_limit(
    db: &Database,
    input: ActivityLimitInput,
) -> Result<ActivityLimit, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::upsert_limit(conn, &input))?)
}

pub fn list_docs(
    db: &Database,
    limit: Option<i64>,
) -> Result<Vec<AccountingDocRow>, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::list_docs(conn, limit.unwrap_or(200).clamp(1, 1000)))?)
}

pub fn list_doc_marks(db: &Database) -> Result<PurchaseDocMarks, AccountingServiceError> {
    Ok(db.with_conn(accounting::list_doc_marks)?)
}

pub fn add_doc(
    db: &Database,
    input: AccountingDocInput,
) -> Result<AccountingDocRow, AccountingServiceError> {
    let dir = docs_dir(db);
    Ok(db.with_conn(|conn| accounting::add_doc(conn, &dir, &input))?)
}

pub fn delete_doc(db: &Database, id: i64) -> Result<(), AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::delete_doc(conn, id))?)
}

pub fn read_doc(
    db: &Database,
    id: i64,
) -> Result<crate::db::accounting::AccountingDocPreview, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::read_doc(conn, id))?)
}

pub fn read_preview_path(
    path: String,
) -> Result<crate::db::accounting::AccountingDocPreview, AccountingServiceError> {
    Ok(accounting::read_preview_path(&path)?)
}

pub fn tax_report(db: &Database, year: i32) -> Result<TaxReport, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::tax_report(conn, year))?)
}

pub fn add_other_income(
    db: &Database,
    income_date: String,
    amount_grosze: i64,
    description: Option<String>,
) -> Result<i64, AccountingServiceError> {
    Ok(db.with_conn(|conn| {
        accounting::add_other_income(conn, &income_date, amount_grosze, description.as_deref())
    })?)
}

pub fn set_vat_status(db: &Database, status: String) -> Result<String, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::set_vat_status(conn, &status))?)
}

pub fn list_audit(
    db: &Database,
    limit: Option<i64>,
) -> Result<Vec<AccountingAuditRow>, AccountingServiceError> {
    Ok(db.with_conn(|conn| accounting::list_audit(conn, limit.unwrap_or(200).clamp(1, 1000)))?)
}
