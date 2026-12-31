use crate::commands::CommandError;
use crate::db::accounting::{
    AccountingConfig, AccountingConfigPatch, AccountingCostInput, AccountingCostRow,
    AccountingDashboard, AccountingDocInput, AccountingDocPreview, AccountingDocRow, PurchaseDocMarks, AccountingPurchasePatch,
    AccountingPurchaseRow, AccountingSalePatch, AccountingSaleRow, AccountingAuditRow,
    ActivityLimit, ActivityLimitInput, Pit36Report, PlatformChannelSummary, PriceSimInput,
    ProfitabilityOpts, ProfitabilityRow, TaxReport,
};
use crate::db::Database;
use crate::services::accounting;
use tauri::State;

#[tauri::command]
pub fn accounting_config(db: State<'_, Database>) -> Result<AccountingConfig, CommandError> {
    Ok(accounting::get_config(&db)?)
}

#[tauri::command]
pub fn set_accounting_config(
    db: State<'_, Database>,
    patch: AccountingConfigPatch,
) -> Result<AccountingConfig, CommandError> {
    Ok(accounting::set_config(&db, patch)?)
}

#[tauri::command]
pub fn accounting_dashboard(
    db: State<'_, Database>,
    from_date: String,
    to_date: String,
) -> Result<AccountingDashboard, CommandError> {
    Ok(accounting::dashboard(&db, from_date, to_date)?)
}

#[tauri::command]
pub fn list_accounting_sales(
    db: State<'_, Database>,
    from_date: Option<String>,
    to_date: Option<String>,
    query: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
) -> Result<Vec<AccountingSaleRow>, CommandError> {
    Ok(accounting::list_sales(&db, from_date, to_date, query, limit, offset)?)
}

#[tauri::command]
pub fn update_accounting_sale(
    db: State<'_, Database>,
    id: i64,
    patch: AccountingSalePatch,
) -> Result<AccountingSaleRow, CommandError> {
    Ok(accounting::update_sale(&db, id, patch)?)
}

#[tauri::command]
pub fn list_accounting_purchases(
    db: State<'_, Database>,
    from_date: Option<String>,
    to_date: Option<String>,
    query: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<AccountingPurchaseRow>, CommandError> {
    Ok(accounting::list_purchases(&db, from_date, to_date, query, limit)?)
}

#[tauri::command]
pub fn update_accounting_purchase(
    db: State<'_, Database>,
    id: i64,
    patch: AccountingPurchasePatch,
) -> Result<AccountingPurchaseRow, CommandError> {
    Ok(accounting::update_purchase(&db, id, patch)?)
}

#[tauri::command]
pub fn delete_accounting_purchase(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(accounting::delete_purchase(&db, id)?)
}

#[tauri::command]
pub fn delete_accounting_purchases(
    db: State<'_, Database>,
    ids: Vec<i64>,
) -> Result<i64, CommandError> {
    Ok(accounting::delete_purchases(&db, &ids)?)
}

#[tauri::command]
pub fn delete_accounting_purchases_filtered(
    db: State<'_, Database>,
    from_date: Option<String>,
    to_date: Option<String>,
    query: Option<String>,
) -> Result<i64, CommandError> {
    Ok(accounting::delete_purchases_filtered(&db, from_date, to_date, query)?)
}

#[tauri::command]
pub fn list_accounting_costs(
    db: State<'_, Database>,
    from_date: Option<String>,
    to_date: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<AccountingCostRow>, CommandError> {
    Ok(accounting::list_costs(&db, from_date, to_date, limit)?)
}

#[tauri::command]
pub fn create_accounting_cost(
    db: State<'_, Database>,
    input: AccountingCostInput,
) -> Result<AccountingCostRow, CommandError> {
    Ok(accounting::create_cost(&db, input)?)
}

#[tauri::command]
pub fn update_accounting_cost(
    db: State<'_, Database>,
    id: i64,
    input: AccountingCostInput,
) -> Result<AccountingCostRow, CommandError> {
    Ok(accounting::update_cost(&db, id, input)?)
}

#[tauri::command]
pub fn delete_accounting_cost(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(accounting::delete_cost(&db, id)?)
}

#[tauri::command]
pub fn accounting_profitability(
    db: State<'_, Database>,
    query: Option<String>,
    include_wanted: Option<bool>,
    wanted_only: Option<bool>,
    location_id: Option<i64>,
    opts: Option<ProfitabilityOpts>,
) -> Result<Vec<ProfitabilityRow>, CommandError> {
    Ok(accounting::profitability(
        &db,
        query,
        include_wanted.unwrap_or(false),
        wanted_only.unwrap_or(false),
        location_id,
        opts.unwrap_or_default(),
    )?)
}

#[tauri::command]
pub fn platform_channel_summary(
    db: State<'_, Database>,
) -> Result<Vec<PlatformChannelSummary>, CommandError> {
    Ok(accounting::platform_channel_summary(&db)?)
}

#[tauri::command]
pub fn simulate_accounting_price(
    db: State<'_, Database>,
    input: PriceSimInput,
) -> Result<ProfitabilityRow, CommandError> {
    Ok(accounting::simulate_price(&db, input)?)
}

#[tauri::command]
pub fn pit36_report(db: State<'_, Database>, year: i32) -> Result<Pit36Report, CommandError> {
    Ok(accounting::pit36(&db, year)?)
}

#[tauri::command]
pub fn export_pit36(
    db: State<'_, Database>,
    year: i32,
    path: String,
    format: String,
) -> Result<String, CommandError> {
    Ok(accounting::export_pit36(&db, year, path, format)?)
}

#[tauri::command]
pub fn list_activity_limits(db: State<'_, Database>) -> Result<Vec<ActivityLimit>, CommandError> {
    Ok(accounting::list_limits(&db)?)
}

#[tauri::command]
pub fn upsert_activity_limit(
    db: State<'_, Database>,
    input: ActivityLimitInput,
) -> Result<ActivityLimit, CommandError> {
    Ok(accounting::upsert_limit(&db, input)?)
}

#[tauri::command]
pub fn list_accounting_docs(
    db: State<'_, Database>,
    limit: Option<i64>,
) -> Result<Vec<AccountingDocRow>, CommandError> {
    Ok(accounting::list_docs(&db, limit)?)
}

#[tauri::command]
pub fn list_purchase_doc_marks(
    db: State<'_, Database>,
) -> Result<PurchaseDocMarks, CommandError> {
    Ok(accounting::list_doc_marks(&db)?)
}

#[tauri::command]
pub fn add_accounting_doc(
    db: State<'_, Database>,
    input: AccountingDocInput,
) -> Result<AccountingDocRow, CommandError> {
    Ok(accounting::add_doc(&db, input)?)
}

#[tauri::command]
pub fn delete_accounting_doc(db: State<'_, Database>, id: i64) -> Result<(), CommandError> {
    Ok(accounting::delete_doc(&db, id)?)
}

#[tauri::command]
pub fn read_accounting_doc(
    db: State<'_, Database>,
    id: i64,
) -> Result<AccountingDocPreview, CommandError> {
    Ok(accounting::read_doc(&db, id)?)
}

#[tauri::command]
pub fn read_preview_path(path: String) -> Result<AccountingDocPreview, CommandError> {
    Ok(accounting::read_preview_path(path)?)
}

#[tauri::command]
pub fn tax_report(db: State<'_, Database>, year: i32) -> Result<TaxReport, CommandError> {
    Ok(accounting::tax_report(&db, year)?)
}

#[tauri::command]
pub fn add_other_income(
    db: State<'_, Database>,
    income_date: String,
    amount_grosze: i64,
    description: Option<String>,
) -> Result<i64, CommandError> {
    Ok(accounting::add_other_income(&db, income_date, amount_grosze, description)?)
}

#[tauri::command]
pub fn set_vat_status(db: State<'_, Database>, status: String) -> Result<String, CommandError> {
    Ok(accounting::set_vat_status(&db, status)?)
}

#[tauri::command]
pub fn list_accounting_audit(
    db: State<'_, Database>,
    limit: Option<i64>,
) -> Result<Vec<AccountingAuditRow>, CommandError> {
    Ok(accounting::list_audit(&db, limit)?)
}
